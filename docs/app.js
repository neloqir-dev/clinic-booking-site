// 画面の動き。判断の中身は logic.js にあり、ここは表示と送信だけを受け持つ。
// 送信先(config.js の BOOKING_ENDPOINT)が空なら「見本」として動き、入力内容はどこにも送信しない。
(function () {
  "use strict";
  var Logic = window.BookingLogic;
  var settings = Logic.DEFAULT_SETTINGS;
  var endpoint = (window.BOOKING_ENDPOINT || "").trim();
  var isDemo = !endpoint;

  var state = { part: "", menu: "", date: "", time: "" };
  var bookedHere = {}; // この画面で受け付けた枠(見本のときに、同じ枠を二度取れないようにする)
  var sequence = 0;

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

  function isTaken(date, time) {
    if (bookedHere[date + " " + time]) return true;
    return isDemo && Logic.isTakenInDemo(date, time);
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
      $("advice").scrollIntoView({ block: "nearest", behavior: "smooth" });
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
  function drawMenuList() {
    Logic.MENUS.forEach(function (menu) {
      var li = el("li");
      li.appendChild(el("span", { class: "menu-name" }, menu.name));
      li.appendChild(el("span", { class: "menu-time" }, menu.minutes + "分"));
      li.appendChild(el("span", { class: "menu-price" }, Logic.formatPrice(menu.price)));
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
      label.appendChild(el("span", { class: "choice-name" }, menu.name));
      label.appendChild(el("span", { class: "choice-fact" }, menu.minutes + "分 " + Logic.formatPrice(menu.price)));
      $("menu-choices").appendChild(label);
    });
  }

  function chooseMenu(menuId) {
    state.menu = menuId;
    var input = document.querySelector('input[name="menu"][value="' + menuId + '"]');
    if (input) input.checked = true;
    // メニューの長さが変わると、選んでいた時刻から始められなくなることがある
    if (state.date && state.time && Logic.timeSlots(state.date, menuId, settings).indexOf(state.time) === -1) {
      state.time = "";
    }
    drawTimes();
    drawSummary();
  }

  // ---------- 予約: 日にちと時刻 ----------
  function drawDays() {
    var box = $("days");
    box.textContent = "";
    Logic.listDays(today, settings).forEach(function (day) {
      var p = day.date.split("-").map(Number);
      var button = el("button", { type: "button", class: "day", "aria-pressed": String(day.date === state.date) });
      button.appendChild(el("span", { class: "day-week" }, Logic.WEEKDAYS[day.weekday]));
      button.appendChild(el("span", { class: "day-num" }, String(p[2])));
      if (p[2] === 1 || day.date === Logic.addDays(today, 1)) {
        button.appendChild(el("span", { class: "day-month" }, p[1] + "月"));
      }
      if (day.closed) {
        button.disabled = true;
        button.appendChild(el("span", { class: "day-closed" }, "休み"));
        button.setAttribute("aria-label", Logic.formatDate(day.date) + " 定休日");
      } else {
        button.setAttribute("aria-label", Logic.formatDate(day.date));
        button.addEventListener("click", function () {
          state.date = day.date;
          state.time = "";
          drawDays();
          drawTimes();
          drawSummary();
        });
      }
      box.appendChild(button);
    });
  }

  function drawTimes() {
    var box = $("times");
    var hint = $("times-hint");
    box.textContent = "";
    if (!state.menu || !state.date) {
      hint.textContent = !state.menu ? "メニューを選ぶと、始められる時刻が表示されます。" : "日にちを選ぶと、始められる時刻が表示されます。";
      return;
    }
    var slots = Logic.timeSlots(state.date, state.menu, settings);
    var open = 0;
    slots.forEach(function (time) {
      var taken = isTaken(state.date, time);
      var button = el("button", { type: "button", class: "time", "aria-pressed": String(time === state.time) }, time);
      if (taken) {
        button.disabled = true;
        button.setAttribute("aria-label", time + " 予約済み");
      } else {
        open++;
        button.addEventListener("click", function () {
          state.time = time;
          drawTimes();
          drawSummary();
        });
      }
      box.appendChild(button);
    });
    hint.textContent = Logic.formatDate(state.date) + "は、" + open + "枠が空いています。線の引かれた時刻は予約済みです。";
  }

  function drawSummary() {
    var menu = Logic.menu(state.menu);
    $("s-menu").textContent = menu ? menu.name + "(" + menu.minutes + "分)" : "まだ選んでいません";
    $("s-price").textContent = menu ? Logic.formatPrice(menu.price) + "(税込)" : "メニューを選ぶと表示されます";
    if (state.date && state.time && menu) {
      $("s-when").textContent = Logic.formatDate(state.date) + " " + state.time + "〜" +
        Logic.endTime({ time: state.time, menu: state.menu });
    } else if (state.date) {
      $("s-when").textContent = Logic.formatDate(state.date) + " 時刻はまだ選んでいません";
    } else {
      $("s-when").textContent = "まだ選んでいません";
    }
  }

  // ---------- 予約: 送信 ----------
  var form = $("book-form");
  var notice = $("notice");
  var FIELDS = ["menu", "date", "time", "name", "email", "phone", "note"];
  var FOCUS = { menu: "#menu-choices input", date: "#days button:not(:disabled)", time: "#times button:not(:disabled)" };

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

  function showNotice(message, isError) {
    notice.hidden = false;
    notice.textContent = message;
    notice.classList.toggle("is-error", !!isError);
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

  function showAfter(input, receipt, withBehind) {
    var menu = Logic.menu(input.menu);
    $("after").hidden = false;
    $("after-receipt").textContent = receipt;
    $("after-text").textContent = input.name + " 様、" + Logic.formatDate(input.date) + " " + input.time +
      "から「" + menu.name + "」でお待ちしています。" +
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
    bookedHere[input.date + " " + input.time] = true;
    state.time = "";
    form.elements.name.value = "";
    form.elements.email.value = "";
    form.elements.phone.value = "";
    form.elements.note.value = "";
    notice.hidden = true;
    drawTimes();
    drawSummary();
    $("after").focus();
    $("after").scrollIntoView({ block: "start", behavior: "smooth" });
  }

  function submitReal(input) {
    var button = $("submit");
    button.disabled = true;
    showNotice("送信しています。", false);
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
      if (result.ok) { showAfter(input, result.receipt, false); return; }
      var errors = result.errors || {};
      showErrors(errors);
      showNotice(errors.form || errors.time || errors.date || "入力内容をご確認ください。", true);
    }).catch(function () {
      showNotice("送信できませんでした。通信の状態を確かめて、もう一度お試しください。", true);
    }).then(function () { button.disabled = false; });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var input = readInput();
    var checked = Logic.validate(input, today, settings, isTaken);
    if (checked.spam) { showNotice("予約を受け付けました。", false); return; }
    showErrors(checked.errors);
    if (!checked.ok) {
      showNotice("入力内容をご確認ください。", true);
      return;
    }
    if (isDemo) {
      sequence++;
      showAfter(input, Logic.receiptNumber(today, sequence), true);
    } else {
      submitReal(input);
    }
  });

  // ---------- はじめの表示 ----------
  $("book-mode").textContent = isDemo
    ? "明日から14日先まで選べます。見本のため、埋まっている枠は自動で作ったもので、入力した内容は送信も保存もされません。"
    : "明日から14日先まで選べます。送信すると、確認のメールが届きます。";
  drawSpine();
  drawParts();
  drawMenuList();
  drawMenuChoices();
  drawDays();
  drawTimes();
  drawSummary();
})();
