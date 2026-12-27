const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Logic = require("../docs/logic.js");

const S = Logic.DEFAULT_SETTINGS;
const TODAY = "2026-11-30"; // 月曜
const valid = (over) => Logic.normalize(Object.assign(
  { menu: "back", date: "2026-12-01", time: "10:00", name: "見本 太郎", email: "taro@example.com" }, over));

test("つらい場所から、合うメニューをすすめる", () => {
  assert.equal(Logic.recommend("neck").menu.id, "neck");
  assert.equal(Logic.recommend("shoulder").menu.id, "neck");
  assert.equal(Logic.recommend("waist").menu.id, "back");
  assert.equal(Logic.recommend("pelvis").menu.id, "pelvis");
  assert.equal(Logic.recommend("knee"), null);
});

test("どの場所にも、実在するメニューが割り当てられている", () => {
  for (const part of Logic.PARTS) assert.ok(Logic.menu(part.menu), part.id);
});

test("予約できる日は明日から14日分で、水曜は定休日", () => {
  const days = Logic.listDays(TODAY, S);
  assert.equal(days.length, 14);
  assert.equal(days[0].date, "2026-12-01");
  assert.equal(days[13].date, "2026-12-14");
  assert.deepEqual(days.filter((d) => d.closed).map((d) => d.date), ["2026-12-02", "2026-12-09"]);
});

test("月をまたぐ日付、うるう年の日付を正しく数える", () => {
  assert.equal(Logic.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(Logic.addDays("2028-02-28", 1), "2028-02-29");
});

test("施術が終わりの時刻を越える枠は出さない", () => {
  const weekday40 = Logic.timeSlots("2026-12-01", "back", S); // 火曜 20時まで、40分
  assert.equal(weekday40[0], "10:00");
  assert.equal(weekday40.at(-1), "19:00");
  const weekday80 = Logic.timeSlots("2026-12-01", "whole", S); // 80分
  assert.equal(weekday80.at(-1), "18:30");
  const weekend60 = Logic.timeSlots("2026-12-05", "first", S); // 土曜 18時まで、60分
  assert.equal(weekend60.at(-1), "17:00");
  assert.deepEqual(Logic.timeSlots("2026-12-02", "back", S), []); // 定休日
});

test("見本の「すでに入っている予約」は、開くたびに変わらず、どのメニューにも空きが残る", () => {
  for (const menu of Logic.MENUS) {
    let taken = 0, total = 0;
    for (const day of Logic.listDays(TODAY, S)) {
      const bookings = Logic.demoBookings(day.date, S);
      assert.deepEqual(bookings, Logic.demoBookings(day.date, S));
      for (const time of Logic.timeSlots(day.date, menu.id, S)) {
        total++;
        if (Logic.hasOverlap(bookings, day.date, time, menu.minutes)) taken++;
      }
    }
    assert.ok(taken > total * 0.1 && taken < total * 0.8, `${menu.id} ${taken}/${total}`);
  }
});

test("見本の「すでに入っている予約」は、たがいに重ならず、営業時間に収まる", () => {
  const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  for (let i = 0; i < 365; i++) {
    const date = Logic.addDays(TODAY, i);
    const close = S.closeByWeekday[Logic.weekday(date)];
    const bookings = Logic.demoBookings(date, S);
    if (close == null) assert.deepEqual(bookings, []);
    bookings.forEach((b, n) => {
      assert.ok(minutesOf(b.time) + b.minutes <= minutesOf(close), `${date} ${b.time}`);
      assert.equal(Logic.hasOverlap(bookings.slice(n + 1), date, b.time, b.minutes), false, `${date} ${b.time}`);
    });
  }
});

test("正しい予約は通る", () => {
  assert.deepEqual(Logic.validate(valid(), TODAY, S), { ok: true, spam: false, errors: {} });
});

test("当日、先すぎる日、定休日、ありえない日付は断る", () => {
  assert.match(Logic.validate(valid({ date: TODAY }), TODAY, S).errors.date, /明日から/);
  assert.match(Logic.validate(valid({ date: "2026-12-15" }), TODAY, S).errors.date, /14日先まで/);
  assert.match(Logic.validate(valid({ date: "2026-12-02" }), TODAY, S).errors.date, /定休日/);
  assert.match(Logic.validate(valid({ date: "2026-02-30" }), TODAY, S).errors.date, /形/);
});

test("メニューが長くて終わりの時刻を越える時刻は断る", () => {
  assert.equal(Logic.validate(valid({ menu: "back", time: "19:00" }), TODAY, S).ok, true);
  assert.match(Logic.validate(valid({ menu: "whole", time: "19:00" }), TODAY, S).errors.time, /受けられません/);
});

test("すでに予約が入っている枠は断る", () => {
  const taken = (date, time) => date === "2026-12-01" && time === "10:00";
  assert.match(Logic.validate(valid(), TODAY, S, taken).errors.time, /すでに予約/);
  assert.equal(Logic.validate(valid({ time: "10:30" }), TODAY, S, taken).ok, true);
});

// 10:00 から80分(11:20 まで)の予約が1つ入っているとき
const TEN_TO_1120 = [{ date: "2026-12-01", time: "10:00", minutes: 80 }];
const takenByLong = (date, time, minutes) => Logic.hasOverlap(TEN_TO_1120, date, time, minutes);

test("施術の途中から始まる予約は断り、終わったあとの予約は受ける", () => {
  const at = (time) => Logic.validate(valid({ time }), TODAY, S, takenByLong);
  for (const time of ["10:00", "10:30", "11:00"]) assert.match(at(time).errors.time || "", /すでに予約/, time);
  assert.equal(at("11:30").ok, true);
});

test("終わりが次の予約にかかる、長いメニューは断る", () => {
  const taken = (date, time, minutes) => Logic.hasOverlap([{ date: "2026-12-01", time: "12:00", minutes: 40 }], date, time, minutes);
  assert.equal(Logic.validate(valid({ menu: "back", time: "11:00" }), TODAY, S, taken).ok, true); // 11:40 まで
  assert.match(Logic.validate(valid({ menu: "whole", time: "11:00" }), TODAY, S, taken).errors.time || "", /すでに予約/); // 12:20 まで
});

test("前の予約が終わる時刻ちょうどからは取れ、1分でも重なれば取れない", () => {
  assert.equal(Logic.hasOverlap(TEN_TO_1120, "2026-12-01", "11:20", 40), false);
  assert.equal(Logic.hasOverlap(TEN_TO_1120, "2026-12-01", "11:19", 40), true);
  assert.equal(Logic.hasOverlap(TEN_TO_1120, "2026-12-01", "09:20", 40), false);
  assert.equal(Logic.hasOverlap(TEN_TO_1120, "2026-12-01", "09:21", 40), true);
  assert.equal(Logic.hasOverlap(TEN_TO_1120, "2026-12-03", "10:30", 40), false); // 別の日
});

test("空き状況の表も、施術の途中の時刻を予約済みにする", () => {
  const week = Logic.weekTable(TODAY, 0, "back", S, takenByLong);
  const at = (time) => week.rows.find((r) => r.time === time).cells[0].state;
  assert.deepEqual(["10:00", "10:30", "11:00", "11:30"].map(at), ["taken", "taken", "taken", "open"]);
});

test("足りない欄は、欄ごとに案内する", () => {
  const result = Logic.validate(Logic.normalize({}), TODAY, S);
  assert.deepEqual(Object.keys(result.errors).sort(), ["date", "email", "menu", "name"]);
});

test("電話番号は任意で、入れたときだけ形を確かめる", () => {
  assert.equal(Logic.validate(valid({ phone: "" }), TODAY, S).ok, true);
  assert.equal(Logic.validate(valid({ phone: "０９０-0000-0000" }), TODAY, S).ok, true);
  assert.ok(Logic.validate(valid({ phone: "123" }), TODAY, S).errors.phone);
});

test("人には見えない欄が埋まっていたら、自動投稿として扱う", () => {
  assert.equal(Logic.validate(valid({ website: "x" }), TODAY, S).spam, true);
});

test("受付の仕組みに送る内容は、決まった項目だけでできている", () => {
  const payload = Logic.toPayload(valid({ note: "腰が重い" }));
  assert.deepEqual(payload, {
    type: "予約", name: "見本 太郎", email: "taro@example.com", phone: "",
    date: "2026-12-01", time: "10:00", party: "1",
    message: "メニュー: 背中と腰の調整(40分)\n腰が重い", website: ""
  });
});

test("お店に届く通知に、終わりの時刻と料金が入る", () => {
  const text = Logic.notifyText(valid({ phone: "090-0000-0000" }), Logic.receiptNumber(TODAY, 1));
  assert.deepEqual(text.split("\n"), [
    "【予約】12月1日(火) 10:00〜10:40",
    "背中と腰の調整(40分・4,400円)",
    "見本 太郎 様 / taro@example.com / 090-0000-0000",
    "受付番号: R-20261130-001"
  ]);
});

test("画面に書いた営業時間が、予約の設定と合っている", () => {
  const html = fs.readFileSync(path.join(__dirname, "../docs/index.html"), "utf8");
  assert.ok(html.includes("<tr><th scope=\"row\">月・火・木・金</th><td>10時〜20時</td></tr>"));
  assert.ok(html.includes("<tr><th scope=\"row\">土・日</th><td>10時〜18時</td></tr>"));
  assert.deepEqual(S.closeByWeekday, ["18:00", "20:00", "20:00", null, "20:00", "20:00", "18:00"]);
  assert.equal(S.open, "10:00");
});

test("送信先が空のまま公開されている(見本として動く)", () => {
  const config = fs.readFileSync(path.join(__dirname, "../docs/config.js"), "utf8");
  assert.match(config, /window\.BOOKING_ENDPOINT = "";/);
});

test("ページ内のリンク先が、すべて存在する", () => {
  const html = fs.readFileSync(path.join(__dirname, "../docs/index.html"), "utf8");
  for (const m of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${m[1]}"`), m[1]);
});

test("1週間の空き状況の表は、横が7日、縦が時刻で、状態が3種類ある", () => {
  const taken = (date, time) => date === "2026-12-01" && time === "10:00";
  const week = Logic.weekTable(TODAY, 0, "back", S, taken);
  assert.deepEqual(week.days.map((d) => d.date), [
    "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"
  ]);
  assert.equal(week.rows[0].time, "10:00");
  assert.equal(week.rows.at(-1).time, "19:00");
  const at = (time, date) => week.rows.find((r) => r.time === time).cells.find((c) => c.date === date).state;
  assert.equal(at("10:00", "2026-12-01"), "taken");
  assert.equal(at("10:30", "2026-12-01"), "open");
  assert.equal(at("10:00", "2026-12-02"), "none"); // 定休日
  assert.equal(at("17:00", "2026-12-05"), "open"); // 土曜は18時まで。40分なら17:00は受けられる
  assert.equal(at("17:30", "2026-12-05"), "none"); // 17:30からは終わらない
});

test("予約できる期間は2週に分かれ、2週目は8日目から始まる", () => {
  assert.equal(Logic.weekCount(S), 2);
  assert.equal(Logic.weekTable(TODAY, 1, "back", S).days[0].date, "2026-12-08");
  assert.equal(Logic.weekTable(TODAY, 1, "back", S).days.length, 7);
});

test("はじめての方向けのメニューは1つだけ", () => {
  assert.deepEqual(Logic.MENUS.filter((m) => m.firstVisit).map((m) => m.id), ["first"]);
});

test("ページで使っている写真は、すべてREADMEに出どころを書いてある", () => {
  const html = fs.readFileSync(path.join(__dirname, "../docs/index.html"), "utf8");
  const readme = fs.readFileSync(path.join(__dirname, "../README.md"), "utf8");
  const photos = [...html.matchAll(/src="images\/(photo-[^"]+)"/g)].map((m) => m[1]);
  assert.ok(photos.length > 0);
  for (const photo of photos) assert.ok(fs.existsSync(path.join(__dirname, "../docs/images", photo)), photo);
  const sources = [...readme.matchAll(/https:\/\/www\.pexels\.com\/photo\/[^\s|]+/g)];
  assert.equal(sources.length, photos.length);
  assert.ok(readme.includes("MITライセンスの対象ではありません"));
  assert.ok(html.includes("Pexels"));
});

// index.html の頭にある、枠の処理を取り出して動かす。framed は、枠の中で開かれたか。
function runFrameGuard(framed) {
  const html = fs.readFileSync(path.join(__dirname, "../docs/index.html"), "utf8");
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const node = () => ({ style: { setProperty(key, value) { this[key] = value; } }, children: [], appendChild(child) { this.children.push(child); } });
  const content = node();
  const document = {
    documentElement: node(), body: node(), createElement: node,
    addEventListener(name, run) { if (name === "DOMContentLoaded") this.ready = run; }
  };
  document.body.children.push(content);
  const self = {};
  const window = { self, top: framed ? {} : self, location: { href: "https://example.com/" } };
  new Function("window", "document", code)(window, document);
  const during = document.documentElement.style.display;
  if (document.ready) document.ready();
  return { during, content, root: document.documentElement, body: document.body };
}

test("ほかのサイトの枠の中では、中身を隠して、新しい画面で開くリンクを出す", () => {
  const page = runFrameGuard(true);
  assert.equal(page.during, "none"); // 読みこみの途中も見せない
  assert.equal(page.content.style.display, "none");
  assert.equal(page.root.style.display, "");
  const link = page.body.children.at(-1).children[0];
  assert.equal(link.target, "_blank");
  assert.equal(link.href, "https://example.com/");
});

test("ふつうに開いたときは、枠の処理は何も変えない", () => {
  const page = runFrameGuard(false);
  assert.equal(page.during, undefined);
  assert.equal(page.content.style.display, undefined);
  assert.equal(page.body.children.length, 1);
});

test("外のフォントを読んでいることを、ページの下に書いてある", () => {
  const html = fs.readFileSync(path.join(__dirname, "../docs/index.html"), "utf8");
  const footer = html.slice(html.indexOf("<footer"));
  assert.ok(html.includes("fonts.googleapis.com"));
  assert.match(footer, /フォント.*Google.*伝わります/);
});
