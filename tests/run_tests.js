#!/usr/bin/env node
/* 自动化测试：从 03-参考成品/index.html 抽取纯逻辑核心（CORE-BEGIN/END 之间）
   在 Node 中运行断言；同时核对 02-输入素材/levels/*.json 与内嵌关卡一致。
   用法：node tests/run_tests.js   （在交付包根目录执行） */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "03-参考成品", "index.html"), "utf8");
const m = html.match(/\/\*CORE-BEGIN\*\/([\s\S]*?)\/\*CORE-END\*\//);
if (!m) { console.log("FAIL 无法从 index.html 抽取核心逻辑"); process.exit(1); }
const Core = new Function(m[1] + "; return Core;")();

let pass = 0, fail = 0;
function check(name, cond, measured) {
  console.log((cond ? "PASS" : "FAIL") + " " + name + (measured !== undefined ? "  [实测: " + measured + "]" : ""));
  cond ? pass++ : fail++;
}
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/* ---- 关卡数据 ---- */
check("关卡总数 = 3", Core.LEVELS.length === 3, Core.LEVELS.length);
const counts = Core.LEVELS.map((_, i) => {
  const b = Core.loadLevel(i);
  return { total: b.length, breakable: Core.breakableLeft(b),
           hard: b.filter(x => x.kind === "hard").length,
           steel: b.filter(x => x.kind === "steel").length,
           drops: b.filter(x => x.drop).map(x => x.drop).sort().join(",") };
});
check("第1关砖块总数 = 84（7行×12列）", counts[0].total === 84, counts[0].total);
check("第1关全部可破（无钢砖）", counts[0].breakable === 84 && counts[0].steel === 0, counts[0].breakable);
check("第1关道具 = laser,multi,wide 各一", counts[0].drops === "laser,multi,wide", counts[0].drops);
check("第2关含硬砖 = 18", counts[1].hard === 18, counts[1].hard);
check("第2关含钢砖 = 4", counts[1].steel === 4, counts[1].steel);
check("第3关含钢砖 ≥ 20", counts[2].steel >= 20, counts[2].steel);
check("第3关可破砖 > 0 且 < 总数", counts[2].breakable > 0 && counts[2].breakable < counts[2].total,
      counts[2].breakable + "/" + counts[2].total);
check("每关行宽均为 12 列", Core.LEVELS.every(l => l.rows.every(r => r.length === 12)));
check("砖块坐标在画布内", [0,1,2].every(i => Core.loadLevel(i).every(b =>
      b.x >= 0 && b.x + b.w <= Core.W && b.y >= 0 && b.y + b.h < Core.PADDLE_Y)));

/* 输入素材 JSON 与内嵌关卡逐行一致 */
for (let i = 0; i < 3; i++) {
  const j = JSON.parse(fs.readFileSync(
    path.join(root, "02-输入素材", "levels", "level" + (i + 1) + ".json"), "utf8"));
  check("level" + (i + 1) + ".json 与内嵌关卡 rows 一致",
        JSON.stringify(j.rows) === JSON.stringify(Core.LEVELS[i].rows), j.name);
  check("level" + (i + 1) + ".json 砖块统计与实算一致",
        j.stats.total === counts[i].total && j.stats.breakable === counts[i].breakable,
        j.stats.total + "/" + j.stats.breakable);
}

/* ---- 初始状态与发球 ---- */
let s = Core.createGame();
check("初始生命 = 3", s.lives === 3, s.lives);
check("初始分数 = 0", s.score === 0, s.score);
check("初始状态 ready，球静止贴挡板", s.status === "ready" && s.balls[0].vx === 0 && s.balls[0].vy === 0);
check("launch 后状态 playing", Core.launch(s) === true && s.status === "playing");
const sp = Math.hypot(s.balls[0].vx, s.balls[0].vy);
check("发球速度 = 330 px/s", near(sp, 330, 0.01), sp.toFixed(2));
check("发球方向向上（vy<0）", s.balls[0].vy < 0, s.balls[0].vy.toFixed(1));
check("重复 launch 无效", Core.launch(s) === false);

/* ---- 挡板 ---- */
s = Core.createGame();
Core.movePaddle(s, -999);
check("挡板左界钳制 = 半宽 42", s.paddleX === 42, s.paddleX);
Core.movePaddle(s, 9999);
check("挡板右界钳制 = 480-42 = 438", s.paddleX === 438, s.paddleX);
Core.movePaddle(s, 200);
check("ready 状态球跟随挡板", s.balls[0].x === 200, s.balls[0].x);

/* ---- 砖块硬度与计分 ---- */
s = Core.createGame(); Core.startLevel(s, 1); s.status = "playing";
const hard = s.bricks.find(b => b.kind === "hard");
let before = s.score;
Core.damageBrick(s, hard);
check("硬砖第一击不碎、hp 2→1、+5 分", hard.alive && hard.hp === 1 && s.score - before === 5, s.score - before);
before = s.score;
Core.damageBrick(s, hard);
check("硬砖第二击击碎、+20 分", !hard.alive && s.score - before === 20, s.score - before);
const steel = s.bricks.find(b => b.kind === "steel");
before = s.score;
Core.damageBrick(s, steel);
check("钢砖不可破、不得分", steel.alive && s.score === before);
s = Core.createGame(); s.status = "playing";
const norm = s.bricks.find(b => b.kind === "normal" && !b.drop);
before = s.score; Core.damageBrick(s, norm);
check("彩虹砖一击碎、+10 分", !norm.alive && s.score - before === 10, s.score - before);

/* ---- 球砖碰撞（模拟步进） ---- */
s = Core.createGame(); Core.launch(s);
const target = s.bricks[s.bricks.length - 1]; // 最下排一块
s.balls[0].x = target.x + target.w / 2; s.balls[0].y = target.y + target.h + 30;
s.balls[0].vx = 0; s.balls[0].vy = -330;
for (let i = 0; i < 30 && target.alive; i++) Core.step(s, 1 / 60);
check("球向上撞击击碎砖块", !target.alive);
check("撞砖后球反弹向下（vy>0）", s.balls[0].vy > 0, s.balls[0].vy.toFixed(1));

/* ---- 墙壁与挡板反弹 ---- */
s = Core.createGame(); Core.launch(s);
s.balls[0].x = 10; s.balls[0].y = 400; s.balls[0].vx = -330; s.balls[0].vy = 0;
Core.step(s, 1 / 30);
check("左墙反弹 vx 变正且不穿墙", s.balls[0].vx > 0 && s.balls[0].x >= Core.BALL_R, s.balls[0].x.toFixed(1));
s = Core.createGame(); Core.launch(s); Core.movePaddle(s, 240);
s.balls[0].x = 240; s.balls[0].y = Core.PADDLE_Y - 20; s.balls[0].vx = 0; s.balls[0].vy = 330;
for (let i = 0; i < 10 && s.balls[0].vy > 0; i++) Core.step(s, 1 / 60);
check("挡板中心接球垂直反弹（|vx|<1, vy<0）", Math.abs(s.balls[0].vx) < 1 && s.balls[0].vy < 0,
      "vx=" + s.balls[0].vx.toFixed(2));
s = Core.createGame(); Core.launch(s); Core.movePaddle(s, 240);
s.balls[0].x = 240 + 40; s.balls[0].y = Core.PADDLE_Y - 20; s.balls[0].vx = 0; s.balls[0].vy = 330;
for (let i = 0; i < 10 && s.balls[0].vy > 0; i++) Core.step(s, 1 / 60);
check("挡板边缘接球大角度反弹（vx>150）", s.balls[0].vx > 150, s.balls[0].vx.toFixed(1));

/* ---- 道具 ---- */
s = Core.createGame(); Core.launch(s);
Core.applyPowerup(s, "laser");
check("激光道具生效 10 秒", s.laserT === 10, s.laserT);
const leftBefore = Core.breakableLeft(s.bricks);
const hits = Core.fireLaser(s);
check("激光双束命中并击碎砖（剩余砖减少）", hits >= 1 && Core.breakableLeft(s.bricks) < leftBefore,
      "hits=" + hits + " left " + leftBefore + "→" + Core.breakableLeft(s.bricks));
check("激光冷却内不可连发", Core.fireLaser(s) === 0);
s = Core.createGame(); Core.launch(s);
Core.applyPowerup(s, "wide");
check("加宽道具：挡板 84→134", s.paddleW === 134, s.paddleW);
for (let i = 0; i < 60 * 13; i++) { s.balls[0].y = 300; s.balls[0].vy = -10; Core.step(s, 1 / 60); }
check("加宽 12 秒后恢复 84", s.paddleW === 84, s.paddleW);
s = Core.createGame(); Core.launch(s);
Core.applyPowerup(s, "multi");
check("多球道具：一球变三球", s.balls.length === 3, s.balls.length);
Core.applyPowerup(s, "multi"); Core.applyPowerup(s, "multi");
check("多球上限 6", s.balls.length === 6, s.balls.length);
/* 道具掉落与接取 */
s = Core.createGame(); s.status = "playing";
const dropBrick = s.bricks.find(b => b.drop === "laser");
Core.damageBrick(s, dropBrick);
check("击碎道具砖掉落激光道具", s.powerups.length === 1 && s.powerups[0].kind === "laser");
Core.movePaddle(s, s.powerups[0].x);
s.powerups[0].y = Core.PADDLE_Y - 4;
Core.step(s, 1 / 60);
check("挡板接住道具后激光生效", s.laserT > 0, s.laserT.toFixed(2));

/* ---- 生命 / 结算 / 过关 ---- */
s = Core.createGame(); Core.launch(s);
s.balls[0].y = Core.H + 30; s.balls[0].vy = 330;
Core.step(s, 1 / 60);
check("球掉落扣 1 命（3→2）且回到 ready", s.lives === 2 && s.status === "ready", s.lives);
s.lives = 1; Core.launch(s);
s.balls[0].y = Core.H + 30; s.balls[0].vy = 330;
Core.step(s, 1 / 60);
check("生命耗尽 → 游戏结束 over", s.lives === 0 && s.status === "over");
s = Core.createGame(); s.status = "playing";
s.bricks.filter(b => b.kind !== "steel").forEach(b => { if (b.alive) Core.damageBrick(s, b); b.alive = false; });
s.bricks.forEach(b => { if (b.kind !== "steel") b.alive = false; });
check("清完可破砖 → 过关 clear（第1关）", s.status === "clear", "score=" + s.score);
check("nextLevel 进入第 2 关且分数保留", Core.nextLevel(s) === true && s.level === 1 && s.score > 0,
      "level=" + (s.level + 1) + " score=" + s.score);
s = Core.createGame(); Core.startLevel(s, 2); s.status = "playing";
s.bricks.forEach(b => { if (b.kind !== "steel") { b.hp = 1; Core.damageBrick(s, b); } });
check("清完第 3 关 → 通关 win", s.status === "win", "score=" + s.score);

/* ---- 长时间模拟稳定性（自动跟球 AI 跑 60 秒游戏时间） ---- */
s = Core.createGame(); Core.launch(s);
let frames = 0;
while (frames < 60 * 60 && s.status !== "over" && s.status !== "win") {
  if (s.status === "ready") Core.launch(s);
  if (s.status === "clear") { Core.nextLevel(s); Core.launch(s); }
  if (s.balls.length) Core.movePaddle(s, s.balls[0].x);
  if (s.laserT > 0) Core.fireLaser(s);
  Core.step(s, 1 / 60); frames++;
}
check("60 秒自动模拟无崩溃、球速守恒", s.balls.every(b => near(Math.hypot(b.vx, b.vy), 330, 1)),
      "frames=" + frames + " status=" + s.status + " score=" + s.score + " lives=" + s.lives);
check("自动模拟确实击碎过砖（分数>0）", s.score > 0, s.score);

/* ---- 静态检查 ---- */
check("index.html 无 http/https 外部引用", !/(?:src|href)\s*=\s*["']https?:\/\//.test(html));
check("index.html 含 canvas 主体", html.includes("<canvas"));
const kb = Buffer.byteLength(html) / 1024;
check("index.html 体积 < 300KB", kb < 300, kb.toFixed(1) + "KB");

console.log("\n合计: " + pass + " PASS, " + fail + " FAIL（共 " + (pass + fail) + " 条断言）");
process.exit(fail ? 1 : 0);
