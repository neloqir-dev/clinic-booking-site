// 画面とテストの両方から使う、判断の部分。
// ブラウザでは window.BookingLogic、Node.js では require で読み込む。
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BookingLogic = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MENUS = [
    { id: "first", name: "はじめての方(検査つき)", minutes: 60, price: 5500, firstVisit: true },
    { id: "neck", name: "首と肩の調整", minutes: 40, price: 4400 },
    { id: "back", name: "背中と腰の調整", minutes: 40, price: 4400 },
    { id: "pelvis", name: "骨盤と姿勢の調整", minutes: 60, price: 6600 },
    { id: "whole", name: "全身の調整", minutes: 80, price: 8800 }
  ];

  // つらい場所と、すすめるメニュー
  var PARTS = [
    { id: "neck", name: "首", menu: "neck", reason: "首のつけ根から肩甲骨までをゆるめます。下を向く時間が長い方に。" },
    { id: "shoulder", name: "肩", menu: "neck", reason: "肩だけでなく、胸の前と腕のつけ根まで見ます。腕が上げにくい方に。" },
    { id: "back", name: "背中", menu: "back", reason: "丸まった背中を起こし、呼吸を深くします。座り仕事が続く方に。" },
    { id: "waist", name: "腰", menu: "back", reason: "腰とおしりの奥の筋肉をゆるめます。立ち上がるときに重さが出る方に。" },
    { id: "pelvis", name: "骨盤", menu: "pelvis", reason: "骨盤の傾きと、立ち方・座り方を整えます。左右の差が気になる方に。" }
  ];

  var DEFAULT_SETTINGS = {
    open: "10:00",
    // 曜日ごとの終わりの時刻(0=日曜)。null は定休日。
    closeByWeekday: ["18:00", "20:00", "20:00", null, "20:00", "20:00", "18:00"],
    stepMinutes: 30,
    daysAhead: 14,
    maxNoteLength: 300
  };

  var TYPE_RESERVATION = "予約"; // 受付の仕組み(form-to-sheet-notifier)と同じ呼び名

  function find(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function menu(id) { return find(MENUS, id); }

  function recommend(partId) {
    var part = find(PARTS, partId);
    if (!part) return null;
    return { part: part, menu: menu(part.menu), reason: part.reason };
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var p = value.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  function addDays(date, days) {
    var p = date.split("-").map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + days));
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }

  function weekday(date) {
    var p = date.split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  }

  function toMinutes(time) {
    var p = time.split(":").map(Number);
    return p[0] * 60 + p[1];
  }
  function toTime(minutes) {
    return pad(Math.floor(minutes / 60)) + ":" + pad(minutes % 60);
  }

  function isClosed(date, settings) {
    return settings.closeByWeekday[weekday(date)] == null;
  }

  // 予約できる日の一覧。当日は受けず、明日から daysAhead 日分。
  function listDays(today, settings) {
    var days = [];
    for (var i = 1; i <= settings.daysAhead; i++) {
      var date = addDays(today, i);
      days.push({ date: date, weekday: weekday(date), closed: isClosed(date, settings) });
    }
    return days;
  }

  // その日に、そのメニューを始められる時刻。施術が終わりの時刻を越えないものだけ。
  function timeSlots(date, menuId, settings) {
    var m = menu(menuId);
    var close = settings.closeByWeekday[weekday(date)];
    if (!m || close == null) return [];
    var slots = [];
    for (var t = toMinutes(settings.open); t + m.minutes <= toMinutes(close); t += settings.stepMinutes) {
      slots.push(toTime(t));
    }
    return slots;
  }

  var WEEK_DAYS = 7;

  // 予約できる期間を、7日ずつに分けたときの週の数
  function weekCount(settings) {
    return Math.ceil(settings.daysAhead / WEEK_DAYS);
  }

  // 1週間分の空き状況の表。横が日にち、縦が時刻。
  // マスの state は open(予約できる)、taken(予約済み)、none(定休日・営業時間外)。
  // taken(date, time, minutes) は、その時刻から minutes 分の間に予約が入っているかを返す関数。
  function weekTable(today, weekIndex, menuId, settings, taken) {
    var minutes = (menu(menuId) || {}).minutes;
    var days = listDays(today, settings).slice(weekIndex * WEEK_DAYS, (weekIndex + 1) * WEEK_DAYS);
    var slotsByDay = days.map(function (day) { return timeSlots(day.date, menuId, settings); });
    var times = [];
    slotsByDay.forEach(function (slots) {
      slots.forEach(function (time) { if (times.indexOf(time) === -1) times.push(time); });
    });
    times.sort();
    var rows = times.map(function (time) {
      return {
        time: time,
        cells: days.map(function (day, i) {
          var state = slotsByDay[i].indexOf(time) === -1 ? "none"
            : (taken && taken(day.date, time, minutes)) ? "taken" : "open";
          return { date: day.date, time: time, state: state };
        })
      };
    });
    return { days: days, rows: rows };
  }

  // bookings([{ date, time, minutes }])のどれかと、time から minutes 分の間が少しでも重なるか。
  // 前の予約が終わる時刻ちょうどから始まるものは、重ならない。
  function hasOverlap(bookings, date, time, minutes) {
    var start = toMinutes(time), end = start + minutes;
    return bookings.some(function (b) {
      var from = toMinutes(b.time);
      return b.date === date && start < from + b.minutes && from < end;
    });
  }

  // 見本の画面で、その日にすでに入っている予約を作る。日付と時刻から決まるので、開くたびに変わらない。
  // 予約どうしは重ならず、営業時間の終わりも越えない。
  function demoBookings(date, settings) {
    var close = settings.closeByWeekday[weekday(date)];
    var bookings = [];
    if (close == null) return bookings;
    var t = toMinutes(settings.open);
    while (t < toMinutes(close)) {
      var hash = hashOf(date + "T" + toTime(t));
      var minutes = MENUS[Math.floor(hash / 10) % MENUS.length].minutes;
      if (hash % 10 < 2 && t + minutes <= toMinutes(close)) {
        bookings.push({ date: date, time: toTime(t), minutes: minutes });
        t += Math.ceil(minutes / settings.stepMinutes) * settings.stepMinutes;
      } else t += settings.stepMinutes;
    }
    return bookings;
  }

  function hashOf(text) {
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    // 似た文字列でも結果がばらけるように、最後にもう一度かき混ぜる
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 2246822507);
    hash ^= hash >>> 13;
    return hash >>> 0;
  }

  function text(value) { return value == null ? "" : String(value); }

  function toHalfWidth(value) {
    return text(value).replace(/[！-～]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).replace(/　/g, " ").trim();
  }

  function normalize(raw) {
    raw = raw || {};
    return {
      menu: text(raw.menu).trim(),
      date: toHalfWidth(raw.date),
      time: toHalfWidth(raw.time),
      name: text(raw.name).replace(/\s+/g, " ").trim(),
      email: toHalfWidth(raw.email).toLowerCase(),
      phone: toHalfWidth(raw.phone).replace(/[^\d+-]/g, ""),
      note: text(raw.note).replace(/\r\n/g, "\n").trim(),
      website: text(raw.website).trim() // 人には見えない欄。自動投稿プログラムだけが埋める
    };
  }

  // taken(date, time, minutes) は、その間に予約が入っているかを返す関数(省略すると、すべて空きとして扱う)
  function validate(input, today, settings, taken) {
    if (input.website) return { ok: false, spam: true, errors: {} };
    var errors = {};

    if (!input.menu) errors.menu = "メニューを選んでください";
    else if (!menu(input.menu)) errors.menu = "選べないメニューが指定されています";

    if (!input.date) errors.date = "日にちを選んでください";
    else if (!isValidDate(input.date)) errors.date = "日にちの形を確認してください";
    else if (input.date <= today) errors.date = "明日からの日にちを選んでください";
    else if (input.date > addDays(today, settings.daysAhead)) {
      errors.date = settings.daysAhead + "日先までの日にちを選んでください";
    } else if (isClosed(input.date, settings)) errors.date = "定休日です。別の日にちを選んでください";

    if (!errors.date && !errors.menu) {
      if (!input.time) errors.time = "時刻を選んでください";
      else if (timeSlots(input.date, input.menu, settings).indexOf(input.time) === -1) {
        errors.time = "この時刻からは、選んだメニューを受けられません";
      } else if (taken && taken(input.date, input.time, menu(input.menu).minutes)) {
        errors.time = "この時刻は、すでに予約が入っています";
      }
    }

    if (!input.name) errors.name = "お名前を入力してください";
    else if (input.name.length > 50) errors.name = "お名前は50文字以内で入力してください";

    if (!input.email) errors.email = "メールアドレスを入力してください";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.email)) errors.email = "メールアドレスの形を確認してください";

    if (input.phone && !/^\+?[\d-]{10,15}$/.test(input.phone)) errors.phone = "電話番号の形を確認してください";

    if (input.note.length > settings.maxNoteLength) {
      errors.note = "気になることは" + settings.maxNoteLength + "文字以内で入力してください";
    }

    return { ok: Object.keys(errors).length === 0, spam: false, errors: errors };
  }

  function endTime(input) {
    return toTime(toMinutes(input.time) + menu(input.menu).minutes);
  }

  function formatPrice(yen) {
    return String(yen).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "円";
  }

  var WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
  function formatDate(date) {
    var p = date.split("-").map(Number);
    return p[1] + "月" + p[2] + "日(" + WEEKDAYS[weekday(date)] + ")";
  }

  // 受付の仕組み(form-to-sheet-notifier)がそのまま受け取れる形にする
  function toPayload(input) {
    var m = menu(input.menu);
    var lines = ["メニュー: " + m.name + "(" + m.minutes + "分)"];
    if (input.note) lines.push(input.note);
    return {
      type: TYPE_RESERVATION,
      name: input.name,
      email: input.email,
      phone: input.phone,
      date: input.date,
      time: input.time,
      party: "1",
      message: lines.join("\n"),
      website: input.website
    };
  }

  function receiptNumber(today, sequence) {
    var s = String(sequence);
    while (s.length < 3) s = "0" + s;
    return "R-" + today.replace(/-/g, "") + "-" + s;
  }

  // お店に届く通知の文面
  function notifyText(input, receipt) {
    var m = menu(input.menu);
    var lines = [
      "【予約】" + formatDate(input.date) + " " + input.time + "〜" + endTime(input),
      m.name + "(" + m.minutes + "分・" + formatPrice(m.price) + ")",
      input.name + " 様 / " + input.email + (input.phone ? " / " + input.phone : "")
    ];
    if (input.note) lines.push("気になること: " + input.note);
    lines.push("受付番号: " + receipt);
    return lines.join("\n");
  }

  return {
    MENUS: MENUS,
    PARTS: PARTS,
    WEEKDAYS: WEEKDAYS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    TYPE_RESERVATION: TYPE_RESERVATION,
    menu: menu,
    recommend: recommend,
    addDays: addDays,
    weekday: weekday,
    listDays: listDays,
    weekCount: weekCount,
    weekTable: weekTable,
    timeSlots: timeSlots,
    hasOverlap: hasOverlap,
    demoBookings: demoBookings,
    normalize: normalize,
    validate: validate,
    endTime: endTime,
    formatPrice: formatPrice,
    formatDate: formatDate,
    toPayload: toPayload,
    receiptNumber: receiptNumber,
    notifyText: notifyText
  };
});
