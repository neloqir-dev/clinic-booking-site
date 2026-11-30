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

test("見本の「埋まっている枠」は、開くたびに変わらず、空きも残る", () => {
  let taken = 0, total = 0;
  for (const day of Logic.listDays(TODAY, S)) {
    for (const time of Logic.timeSlots(day.date, "back", S)) {
      total++;
      if (Logic.isTakenInDemo(day.date, time)) taken++;
      assert.equal(Logic.isTakenInDemo(day.date, time), Logic.isTakenInDemo(day.date, time));
    }
  }
  assert.ok(taken > total * 0.1 && taken < total * 0.5, `${taken}/${total}`);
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
