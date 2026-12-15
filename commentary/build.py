#!/usr/bin/env python3
"""Single source for the Bilibili commentary of recordings/characters-nano.mp4 (assets/demo.mp4).
Generates script.md (for humans + the voice agent), narration.json (segments) and narration.srt.
Run: python3 commentary/build.py"""
import json, re, os

VIDEO_LEN = 352.8      # original recording length (s)
OUTRO_PAD = 10.0       # freeze-frame added for the outro → bilibili-video.mp4 is 362.8 s
MAX_RATE = 4.8         # Chinese chars per second, upper bound for this energetic style

# (id, start, end, emotion/direction, on-screen event, line)
SEG = [
 ("S01", 0.0, 11.5, "开场·元气满满，语速稍快", "开场：空桌，状态栏显示“正在下载本地模型 100%”",
  "哈喽哈喽~各位观众老爷好呀！今天打牌的不是人哦，是三个住在浏览器里的小AI，来一场德州扑克生死局！"),
 ("S02", 11.8, 19.6, "介绍角色·俏皮", "第1手开始，盲注50/100，每人只有25个大盲；毒蛇是庄位",
  "左边冷血毒蛇，右边幸运牛仔，下面是疯子马哥，人设一个比一个嚣张~"),
 ("S03", 20.0, 30.6, "吐槽·忍不住笑", "毒蛇(9♠8♣)翻牌前弃牌；理由“牌太弱，翻牌有人下注就弃，不需要诈唬”",
  "第一手毒蛇就弃牌了！它说牌太弱，翻牌有人下注就弃……蛇蛇，翻牌都还没发呢，你在说啥呀~"),
 ("S04", 31.0, 41.6, "开心·偏爱玄学", "幸运牛仔(K♠9♥)小盲补齐50；理由“拿着K9，好运要来了”",
  "牛仔拿着K和9补了个盲，说好运马上就来！好好好，玄学选手我最喜欢了~"),
 ("S05", 42.0, 56.6, "夸张吐槽", "疯子马哥(Q♠5♥)加注到200；理由“Lou已经下注了，钱我拿定了”",
  "疯子马哥拿着Q和5就加注到两百！理由是牛仔已经下注了，钱我拿定了……哥，人家只是补了个盲啊！"),
 ("S06", 57.0, 70.2, "激动·呼吁弹幕互动", "牛仔跟注100；翻牌 A♥ 8♦ K♥，牛仔中了一对K",
  "翻牌！红桃A、方块8、红桃K！牛仔中了一对K诶！弹幕猜猜，疯子马哥会不会继续发疯？会的扣1！"),
 ("S07", 70.5, 81.6, "宠溺地嫌弃", "牛仔想“跟注”，可没人下注，系统改成过牌",
  "牛仔说我要跟注，可是根本没人下注呀，系统只好帮他改成过牌，笨蛋牛仔~"),
 ("S08", 82.0, 93.2, "高能·模仿中二语气", "马哥下注2000（底池才400）；理由“沉默就是软弱，准备被碾碎吧”",
  "来了来了！马哥直接下注两千！底池才四百啊！还放狠话：沉默就是软弱，准备被碾碎吧！好中二哦！"),
 ("S09", 93.5, 106.6, "惊讶·好笑", "牛仔跟注2000；转牌 3♣",
  "牛仔秒跟两千！转牌梅花3。他说有一对K，肯定走运……嗯，这次他居然说对了诶！"),
 ("S10", 107.0, 118.2, "悬念·放慢一点", "牛仔又过牌；马哥只剩300",
  "牛仔又过牌了。马哥只剩三百个筹码，接下来会怎样呢？"),
 ("S11", 118.5, 133.6, "高能·捧腹", "马哥想下注2000但只剩300，系统改为全下；理由“这把稳赢”",
  "马哥全下！想下两千结果只剩三百，系统直接帮他全下！他说这把稳赢……可他手里只有Q和5，纯纯的空气诈唬呀！"),
 ("S12", 134.0, 144.6, "揭晓·拜拜手", "牛仔跟注；河牌 J♥；牛仔一对K赢下5000，马哥第3名出局",
  "牛仔跟了！河牌红桃J！亮牌，牛仔一对K，马哥什么都没有！疯子马哥第一手就被淘汰啦，拜拜~"),
 ("S13", 145.0, 158.6, "进入单挑·吐槽", "第2手单挑：牛仔(A♠5♦) 5000 对 毒蛇(A♦7♦) 2500；牛仔补盲，理由还在想上一手",
  "第二手变单挑！牛仔拿A和5，毒蛇拿方块A和7。牛仔先跟了五十，理由居然还在想上一手……金鱼记忆实锤了~"),
 ("S14", 159.0, 178.6, "小坏笑·吐槽记仇", "毒蛇加注到1000；理由“对手刚赢了大锅，我要让他痛”",
  "毒蛇加注到一千！它说对手刚赢了大锅，我要让他痛！哇，好记仇的蛇蛇！牛仔你小心哦，同样是A，对面的踢脚比你大~"),
 ("S15", 179.0, 191.6, "解说·认真一点", "牛仔跟注900；翻牌 A♥ 8♦ 10♣，双方都是一对A，毒蛇踢脚7领先",
  "翻牌红桃A、方块8、梅花10！两个人都中了一对A！可是毒蛇的踢脚是7，牛仔是5，毒蛇领先！"),
 ("S16", 192.0, 208.2, "紧张·吊胃口", "毒蛇全下1500；理由“展现统治力，对手大概率在诈唬”",
  "毒蛇直接全下一千五！它说要展现统治力，对面大概率在诈唬。它不知道自己领先，但巧了，它真的领先！牛仔跟不跟呢？"),
 ("S17", 208.5, 222.0, "震惊·尖叫一下", "牛仔跟注；转牌 9♠ 河牌 J♥，毒蛇凑成顺子(7-J)赢下5000",
  "牛仔跟了！转牌黑桃9，河牌红桃J，毒蛇凑成顺子！本来就领先，还要再补一刀，蛇蛇好狠啊！筹码反超啦！"),
 ("S18", 224.5, 239.6, "怀疑人生·撒娇吐槽", "第3手：毒蛇(6♠3♠)加注到200；理由“牛仔很被动，我要打价值”",
  "第三手，毒蛇拿着黑桃6和3又加注到两百，说牛仔太被动，我要打价值。拿6和3打价值？蛇蛇你认真的吗~"),
 ("S19", 240.0, 257.2, "无奈·好笑", "牛仔(9♠8♠)跟注，理由“有A还有同花”；翻牌 K♦ 9♣ 7♣，牛仔一对9",
  "牛仔跟注，理由是有A还有同花……可他拿的明明是黑桃9和8呀！翻牌方块K、梅花9、梅花7，牛仔中了一对9！"),
 ("S20", 257.5, 271.2, "期待·互动", "牛仔过牌；理由“一对9，好运来了，准备全下”",
  "牛仔过牌，说一对9，好运又来了，准备全下！弹幕来猜猜，毒蛇会怎么办？"),
 ("S21", 271.5, 287.6, "爆笑·难以置信", "毒蛇在可以免费过牌时弃牌！理由“没机会赢牛仔”；牛仔赢400",
  "欸欸欸？毒蛇弃牌了？对面明明只是过牌，它免费看牌都不要，直接扔了！还说我没机会了……蛇蛇你好怂哦，笑死我了~"),
 ("S22", 288.0, 298.6, "决战前·宠溺吐槽", "第4手（最后一手）：牛仔(Q♣2♦)补盲；理由“2是幸运数字，而且我有A”",
  "最后一手！牛仔拿着Q和2跟注，说2是幸运数字，而且我有A……没有A呀，牛仔你清醒一点！"),
 ("S23", 299.0, 313.6, "吐槽·加速", "毒蛇(8♦6♣)加注到2000；理由“我是短码，要偷盲”（其实它是大码）",
  "毒蛇直接加到两千！理由是我是短码，要偷盲。你明明是大码好不好！这条蛇今天一直在胡说八道~"),
 ("S24", 314.0, 327.6, "解说·小声八卦", "牛仔跟注1900，理由“Q2是同花”（并不是）；翻牌 A♥ K♠ 10♠，双方都没中，牛仔Q高领先",
  "牛仔跟了，说Q和2是同花……根本不是同花呀！翻牌红桃A、黑桃K、黑桃10，谁都没中，现在其实是牛仔领先一点点哦~"),
 ("S25", 328.0, 343.6, "紧张拉满·呼吁弹幕", "毒蛇下注2000；理由“顶对强踢脚”（它手里是8和6）；牛仔只剩700",
  "毒蛇下注两千，说自己是顶对强踢脚。它手里是8和6啊，哪来的顶对！牛仔只剩七百，跟不跟？弹幕帮他决定！"),
 ("S26", 344.0, 352.6, "高潮·大喊", "牛仔全下跟注；转牌10♣（牛仔仍领先）河牌6♦，毒蛇两对反杀，牛仔第2名出局，毒蛇夺冠",
  "跟了！转牌10，牛仔还领先……河牌6！毒蛇两对反杀！毒蛇夺冠！"),
 ("S27", 353.0, 362.6, "片尾·甜甜告别", "【片尾定格，需加10秒】冠军横幅“Viper wins!”",
  "今天的AI德州就到这里啦！喜欢的话一键三连，关注我，下期看更离谱的AI牌局~拜拜！"),
]

def tts_text(s):
    return re.sub(r"[~“”\"]", "", s)

def han_len(s):
    return len(re.sub(r"[\s，。！？、…~：；“”\"（）()]", "", s))

def ts(t, srt=False):
    h, r = divmod(t, 3600); m, s = divmod(r, 60)
    if srt:
        return f"{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s-int(s))*1000)):03d}"
    return f"{int(m):02d}:{s:04.1f}"

problems = []
prev_end = -1
for sid, a, b, *_ , line in SEG:
    rate = han_len(line) / (b - a)
    if rate > MAX_RATE: problems.append(f"{sid}: {rate:.1f} 字/秒 超过 {MAX_RATE}")
    if a < prev_end: problems.append(f"{sid}: 与上一段重叠")
    prev_end = b
if problems:
    raise SystemExit("\n".join(problems))

here = os.path.dirname(os.path.abspath(__file__))
segments = [dict(id=sid, start=a, end=b, max_duration=round(b - a, 1), emotion=emo, scene=scene,
                 subtitle=line, tts_text=tts_text(line), chars=han_len(line))
            for sid, a, b, emo, scene, line in SEG]
json.dump(dict(video="bilibili-video.mp4 (= assets/demo.mp4 + 10 s freeze-frame outro)",
               video_length=VIDEO_LEN + OUTRO_PAD, language="zh-CN",
               voice_style="A cute young adult female anime character voice, high-pitched, soft, sweet, playful, slightly coquettish, energetic Chinese gaming streamer style.",
               segments=segments), open(os.path.join(here, "narration.json"), "w"), ensure_ascii=False, indent=2)

with open(os.path.join(here, "narration.srt"), "w") as f:
    for i, s in enumerate(segments, 1):
        f.write(f"{i}\n{ts(s['start'], True)} --> {ts(s['end'], True)}\n{s['subtitle']}\n\n")

rows = "\n".join(
    f"| {s['id']} | {ts(s['start'])}–{ts(s['end'])} | {s['max_duration']}s / {s['chars']}字 | {s['scene']} | **{s['emotion']}** | {s['subtitle']} |"
    for s in segments)
tpl = open(os.path.join(here, "script.template.md")).read()
open(os.path.join(here, "script.md"), "w").write(tpl.replace("{{TIMELINE}}", rows))
print(f"OK: {len(segments)} segments, max rate {max(s['chars']/s['max_duration'] for s in segments):.2f} 字/秒")
