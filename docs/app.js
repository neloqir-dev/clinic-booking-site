// 画面の動き。判断の中身は logic.js にあり、ここは表示と送信だけを受け持つ。
// 送信先(config.js の BOOKING_ENDPOINT)が空なら「見本」として動き、入力内容はどこにも送信しない。
(function () {
  "use strict";
  var Logic = window.BookingLogic;
  var settings = Logic.DEFAULT_SETTINGS;
  var endpoint = (window.BOOKING_ENDPOINT || "").trim();
  var isDemo = !endpoint;

  var state = { part: "", menu: "", date: "", time: "", week: 0 };
  var bookedHere = []; // この画面で受け付けた予約(見本のときに、時間の重なる予約を取れないようにする)
  var sequence = 0;

  // 動きを減らす設定にしている端末では、なめらかなスクロールを使わない
  function calmMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    if (text != null) node.textContent = text;
    return node;
  }

  function todayInJapan() {
    var now = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return now.toISOString().slice(0, 10);
  }
  var today = todayInJapan();

  // その時刻から minutes 分の間に、すでに入っている予約と重なるか
  function isTaken(date, time, minutes) {
    var bookings = isDemo ? bookedHere.concat(Logic.demoBookings(date, settings)) : bookedHere;
    return Logic.hasOverlap(bookings, date, time, minutes);
  }

  // ---------- 背骨の図 ----------
  // 横から見た背骨。首は前へ、背中は後ろへ、腰はまた前へ反る。
  var SVG = "http://www.w3.org/2000/svg";
  var REGIONS = [
    { part: "neck", count: 7 },
    { part: "shoulder", count: 4 },
    { part: "back", count: 8 },
    { part: "waist", count: 5 }
  ];

  function drawSpine() {
    var svg = $("spine");
    var groups = {};
    Logic.PARTS.forEach(function (part) {
      var g = document.createElementNS(SVG, "g");
      g.setAttribute("class", "bone-group");
      g.setAttribute("data-part", part.id);
      g.addEventListener("click", function () { choosePart(part.id, true); });
      svg.appendChild(g);
      groups[part.id] = g;
    });

    var y = 14, index = 0, total = 24;
    REGIONS.forEach(function (region) {
      for (var i = 0; i < region.count; i++, index++) {
        var t = index / (total - 1);
        var width = 30 + t * 40;
        var height = 11 + t * 9;
        var x = 110 + Math.sin(t * Math.PI * 2.1 + 0.5) * 22;
        var tilt = Math.cos(t * Math.PI * 2.1 + 0.5) * 12;
        var rect = document.createElementNS(SVG, "rect");
        rect.setAttribute("x", (x - width / 2).toFixed(1));
        rect.setAttribute("y", y.toFixed(1));
        rect.setAttribute("width", width.toFixed(1));
        rect.setAttribute("height", height.toFixed(1));
        rect.setAttribute("rx", (height / 2.4).toFixed(1));
        rect.setAttribute("transform", "rotate(" + tilt.toFixed(1) + " " + x.toFixed(1) + " " + (y + height / 2).toFixed(1) + ")");
        groups[region.part].appendChild(rect);
        y += height + 5;
      }
    });

    // 骨盤(仙骨)
    var sacrum = document.createElementNS(SVG, "path");
    var sx = 110 + Math.sin(Math.PI * 2.1 + 0.5) * 22;
    sacrum.setAttribute("d", "M" + (sx - 40) + " " + y + " h80 q-4 44 -34 62 q-8 5 -16 -2 q-28 -20 -30 -60z");
    groups.pelvis.appendChild(sacrum);
  }

  // ---------- つらい場所を選ぶ ----------
  function choosePart(partId, focusAdvice) {
    var advice = Logic.recommend(partId);
    if (!advice) return;
    state.part = partId;
    Array.prototype.forEach.call($("parts").children, function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.part === partId));
    });
    Array.prototype.forEach.call($("spine").children, function (g) {
      g.classList.toggle("is-on", g.getAttribute("data-part") === partId);
    });
    $("advice-empty").hidden = true;
    $("advice-body").hidden = false;
    $("advice").classList.add("is-filled");
    $("advice-part").textContent = advice.part.name + "がつらい方へ";
    $("advice-menu").textContent = advice.menu.name;
    $("advice-fact").textContent = advice.menu.minutes + "分 " + Logic.formatPrice(advice.menu.price);
    $("advice-reason").textContent = advice.reason;
    $("advice-book").dataset.menu = advice.menu.id;
    if (focusAdvice && window.matchMedia("(max-width: 56rem)").matches) {
      $("advice").scrollIntoView({ block: "nearest", behavior: calmMotion() ? "auto" : "smooth" });
    }
  }

  function drawParts() {
    Logic.PARTS.forEach(function (part) {
      var button = el("button", { type: "button", "aria-pressed": "false", "data-part": part.id }, part.name);
      button.addEventListener("click", function () { choosePart(part.id, true); });
      $("parts").appendChild(button);
    });
    $("advice-book").addEventListener("click", function () {
      chooseMenu(this.dataset.menu);
    });
  }

  // ---------- メニューの一覧 ----------
  function firstBadge() {
    return el("span", { class: "badge" }, "はじめての方");
  }

  function drawMenuList() {
    Logic.MENUS.forEach(function (menu) {
      var li = el("li");
      var name = el("span", { class: "menu-name" }, menu.name);
      if (menu.firstVisit) name.appendChild(firstBadge());
      li.appendChild(name);
      li.appendChild(el("span", { class: "menu-time" }, menu.minutes + "分"));
      li.appendChild(el("span", { class: "menu-price" }, Logic.formatPrice(menu.price)));
      var book = el("button", { type: "button", class: "menu-book", "aria-label": menu.name + "を予約する" }, "予約する");
      book.addEventListener("click", function () {
        chooseMenu(menu.id);
        showStage("input");
      });
      li.appendChild(book);
      $("menu-list").appendChild(li);
    });
  }

  // ---------- 予約: メニュー ----------
  function drawMenuChoices() {
    Logic.MENUS.forEach(function (menu) {
      var label = el("label", { class: "choice" });
      var input = el("input", { type: "radio", name: "menu", value: menu.id });
      input.addEventListener("change", function () { chooseMenu(menu.id); });
      label.appendChild(input);
      var name = el("span", { class: "choice-name" }, menu.name);
      if (menu.firstVisit) name.appendChild(firstBadge());
      label.appendChild(name);
      label.appendChild(el("span", { class: "choice-fact" }, menu.minutes + "分 " + Logic.formatPrice(menu.price)));
      $("menu-choices").appendChild(label);
    });
  }

  function chooseMenu(menuId) {
    state.menu = menuId;
    var input = document.querySelector('input[name="menu"][value="' + menuId + '"]');
    if (input) input.checked = true;
    // メニューの長さが変わると、選んでいた時刻から始められなくなったり、次の予約に重なったりすることがある
    if (state.date && state.time && (Logic.timeSlots(state.date, menuId, settings).indexOf(state.time) === -1 ||
      isTaken(state.date, state.time, Logic.menu(menuId).minutes))) {
      state.date = "";
      state.time = "";
    }
    drawWeek();
    drawSummary();
  }

  // ---------- 予約: 1週間の空き状況の表 ----------
  var MARKS = { open: "○", taken: "×", none: "−" };
  var WORDS = { open: "予約できます", taken: "予約済み", none: "受付なし" };

  function drawWeek() {
    // メニューを選ぶ前は、いちばん短いメニューの長さで空きを見せる
    var menuId = state.menu || "neck";
    var week = Logic.weekTable(today, state.week, menuId, settings, isTaken);
    var table = $("avail");
    table.textContent = "";

    var head = el("tr");
    head.appendChild(el("th", { scope: "col", class: "avail-corner" }, "時刻"));
    week.days.forEach(function (day) {
      var p = day.date.split("-").map(Number);
      var th = el("th", { scope: "col", class: "avail-day" + (day.closed ? " is-closed" : day.weekday === 6 ? " is-sat" : day.weekday === 0 ? " is-sun" : "") });
      th.appendChild(el("span", { class: "avail-week" }, Logic.WEEKDAYS[day.weekday]));
      th.appendChild(el("span", { class: "avail-date" }, p[1] + "/" + p[2]));
      if (day.closed) th.appendChild(el("span", { class: "avail-closed" }, "休み"));
      head.appendChild(th);
    });
    var thead = el("thead");
    thead.appendChild(head);
    table.appendChild(thead);

    var open = 0;
    var tbody = el("tbody");
    week.rows.forEach(function (row) {
      var tr = el("tr");
      tr.appendChild(el("th", { scope: "row", class: "avail-time" }, row.time));
      row.cells.forEach(function (cell) {
        var td = el("td", { class: "is-" + cell.state });
        var label = Logic.formatDate(cell.date) + " " + cell.time + " " + WORDS[cell.state];
        if (cell.state === "open") {
          open++;
          var selected = cell.date === state.date && cell.time === state.time;
          var button = el("button", { type: "button", "aria-label": label, "aria-pressed": String(selected) }, MARKS.open);
          button.addEventListener("click", function () {
            state.date = cell.date;
            state.time = cell.time;
            drawWeek();
            drawSummary();
            var again = table.querySelector('button[aria-pressed="true"]');
            if (again) again.focus();
          });
          td.appendChild(button);
        } else {
          td.appendChild(el("span", { "aria-label": label, role: "img" }, MARKS[cell.state]));
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    var first = week.days[0], last = week.days[week.days.length - 1];
    $("week-label").textContent = Logic.formatDate(first.date) + " から " + Logic.formatDate(last.date);
    $("week-prev").disabled = state.week === 0;
    $("week-next").disabled = state.week >= Logic.weekCount(settings) - 1;
    $("times-hint").textContent = (state.menu
      ? "「" + Logic.menu(state.menu).name + "」を始められる時刻です。"
      : "メニューを選ぶと、その長さに合わせて表が変わります。") +
      "この週は " + open + "枠が空いています。" +
      (isDemo ? "(見本の空き状況です)" : "");
  }

  $("week-prev").addEventListener("click", function () { state.week--; drawWeek(); });
  $("week-next").addEventListener("click", function () { state.week++; drawWeek(); });

  function drawSummary() {
    var menu = Logic.menu(state.menu);
    $("s-menu").textContent = menu ? menu.name + "(" + menu.minutes + "分)" : "まだ選んでいません";
    $("s-price").textContent = menu ? Logic.formatPrice(menu.price) + "(税込)" : "メニューを選ぶと表示されます";
    $("s-when").textContent = state.date && state.time && menu
      ? whenText({ date: state.date, time: state.time, menu: state.menu })
      : "まだ選んでいません";
  }

  function whenText(input) {
    return Logic.formatDate(input.date) + " " + input.time + "〜" + Logic.endTime(input);
  }

  // ---------- 予約: 入力 → 確認 → 完了 ----------
  var form = $("book-form");
  var notice = $("notice");
  var pending = null; // 確認の画面に出している予約
  var FIELDS = ["menu", "date", "time", "name", "email", "phone", "note"];
  var FOCUS = { menu: "#menu-choices input", date: "#avail button", time: "#avail button" };

  function showStage(stage) {
    $("stage-input").hidden = stage !== "input";
    $("stage-confirm").hidden = stage !== "confirm";
    $("after").hidden = stage !== "done";
    Array.prototype.forEach.call($("stages").children, function (li) {
      if (li.dataset.stage === stage) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
    var target = stage === "confirm" ? $("stage-confirm") : stage === "done" ? $("after") : null;
    if (target) target.focus();
    $("stages").scrollIntoView({ block: "start", behavior: calmMotion() ? "auto" : "smooth" });
  }

  function showErrors(errors) {
    var first = null;
    FIELDS.forEach(function (key) {
      var box = $("e-" + key);
      var message = errors[key];
      box.hidden = !message;
      box.textContent = message || "";
      var input = form.elements[key];
      if (input && input.setAttribute) {
        if (message) input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
      }
      if (message && !first) first = FOCUS[key] ? document.querySelector(FOCUS[key]) : input;
    });
    if (first && first.focus) first.focus();
  }

  function showNotice(box, message, isError) {
    box.hidden = false;
    box.textContent = message;
    box.classList.toggle("is-error", !!isError);
  }

  function readInput() {
    return Logic.normalize({
      menu: state.menu,
      date: state.date,
      time: state.time,
      name: form.elements.name.value,
      email: form.elements.email.value,
      phone: form.elements.phone.value,
      note: form.elements.note.value,
      website: form.elements.website.value
    });
  }

  function showConfirm(input) {
    var menu = Logic.menu(input.menu);
    var list = $("confirm-list");
    list.textContent = "";
    [
      ["メニュー", menu.name + "(" + menu.minutes + "分)"],
      ["日時", whenText(input)],
      ["料金", Logic.formatPrice(menu.price) + "(税込)"],
      ["お名前", input.name],
      ["メールアドレス", input.email],
      ["電話番号", input.phone || "入力なし"],
      ["気になること", input.note || "入力なし"]
    ].forEach(function (pair) {
      var div = el("div");
      div.appendChild(el("dt", {}, pair[0]));
      div.appendChild(el("dd", {}, pair[1]));
      list.appendChild(div);
    });
    pending = input;
    $("confirm-notice").hidden = true;
    showStage("confirm");
  }

  function showDone(input, receipt, withBehind) {
    var menu = Logic.menu(input.menu);
    $("after-receipt").textContent = receipt;
    $("after-text").textContent = input.name + " 様、" + whenText(input) +
      "の「" + menu.name + "」でお待ちしています。" +
      (isDemo ? "(見本のため、実際には送信していません)" : "確認のメールをお送りしました。");
    document.querySelector(".behind").hidden = !withBehind;
    if (withBehind) {
      $("after-message").textContent = Logic.notifyText(input, receipt);
      var payload = Logic.toPayload(input);
      var row = $("after-row");
      row.textContent = "";
      var tr = el("tr");
      [receipt, input.name, input.date, input.time, payload.message, "未対応"].forEach(function (value) {
        tr.appendChild(el("td", {}, value));
      });
      row.appendChild(tr);
    }
    bookedHere.push({ date: input.date, time: input.time, minutes: menu.minutes });
    pending = null;
    state.date = "";
    state.time = "";
    form.elements.name.value = "";
    form.elements.email.value = "";
    form.elements.phone.value = "";
    form.elements.note.value = "";
    notice.hidden = true;
    drawWeek();
    drawSummary();
    showStage("done");
  }

  function backToInput(errors, message) {
    showStage("input");
    showErrors(errors || {});
    if (message) showNotice(notice, message, true);
  }

  function submitReal(input) {
    var button = $("submit");
    button.disabled = true;
    showNotice($("confirm-notice"), "送信しています。", false);
    // text/plain で送ると、ブラウザの事前確認(プリフライト)が不要になり、受付の仕組みで受け取れる
    return fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Logic.toPayload(input)),
      redirect: "follow"
    }).then(function (response) {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).then(function (result) {
      if (result.ok) { showDone(input, result.receipt, false); return; }
      var errors = result.errors || {};
      backToInput(errors, errors.form || errors.time || errors.date || "入力内容をご確認ください。");
    }).catch(function () {
      showNotice($("confirm-notice"), "送信できませんでした。通信の状態を確かめて、もう一度お試しください。", true);
    }).then(function () { button.disabled = false; });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var input = readInput();
    var checked = Logic.validate(input, today, settings, isTaken);
    if (checked.spam) { showNotice(notice, "予約を受け付けました。", false); return; }
    showErrors(checked.errors);
    if (!checked.ok) {
      showNotice(notice, "入力内容をご確認ください。", true);
      return;
    }
    notice.hidden = true;
    showConfirm(input);
  });

  $("back").addEventListener("click", function () { backToInput(); });
  $("again").addEventListener("click", function () { showStage("input"); });

  $("submit").addEventListener("click", function () {
    if (!pending) return;
    if (isDemo) {
      sequence++;
      showDone(pending, Logic.receiptNumber(today, sequence), true);
    } else {
      submitReal(pending);
    }
  });

  // ---------- はじめの表示 ----------
  $("book-mode").textContent = isDemo
    ? "明日から14日先まで、前日の23時59分まで予約できます。見本のため、予約済みの枠は自動で作ったもので、入力した内容は送信も保存もされません。"
    : "明日から14日先まで、前日の23時59分まで予約できます。予約すると、確認のメールが届きます。";
  drawSpine();
  drawParts();
  drawMenuList();
  drawMenuChoices();
  drawWeek();
  drawSummary();

  // 表の日にちの見出しを、上の帯のすぐ下に留める(スマートフォンでは帯を留めないので 0)
  function setStickyTop() {
    var top = document.querySelector(".top");
    var fixed = getComputedStyle(top).position === "sticky";
    document.documentElement.style.setProperty("--sticky-top", (fixed ? top.offsetHeight : 0) + "px");
  }
  setStickyTop();
  window.addEventListener("resize", setStickyTop);

  // スマートフォンの下のボタンは、予約の欄が見えている間は隠す
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      $("bottom-book").classList.toggle("is-hidden", entries[0].isIntersecting);
    }, { threshold: 0.02 }).observe($("book"));
  }
})();
