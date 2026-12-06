from pathlib import Path
from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.shapes import MSO_CONNECTOR
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt


ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / "NLP_WhyLab_开题汇报.pptx"
ASSETS = ROOT / "artifacts"

prs = Presentation()
prs.slide_width = Inches(13.333)
prs.slide_height = Inches(7.5)

NAVY = RGBColor(24, 38, 70)
PURPLE = RGBColor(111, 79, 213)
TEAL = RGBColor(35, 164, 170)
ORANGE = RGBColor(232, 143, 54)
GRAY = RGBColor(96, 110, 137)
LIGHT = RGBColor(235, 239, 247)
WHITE = RGBColor(255, 255, 255)
FONT = "Microsoft YaHei"


def text(slide, x, y, w, h, value, size=22, color=NAVY, bold=False,
         align=PP_ALIGN.LEFT, margin=0, valign=MSO_ANCHOR.TOP):
    shape = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = shape.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(margin)
    tf.margin_top = tf.margin_bottom = Inches(margin)
    tf.vertical_anchor = valign
    for i, line in enumerate(value.split("\n")):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.text = line
        p.alignment = align
        p.space_before = Pt(0)
        p.space_after = Pt(0)
        p.font.name = FONT
        p.font.size = Pt(size)
        p.font.bold = bold
        p.font.color.rgb = color
    return shape


def line(slide, x1, y1, x2, y2, color=LIGHT, width=1.5):
    shape = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1),
                                       Inches(x2), Inches(y2))
    shape.line.color.rgb = color
    shape.line.width = Pt(width)
    return shape


def rect(slide, x, y, w, h, fill=PURPLE, radius=False):
    s = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE,
                               Inches(x), Inches(y), Inches(w), Inches(h))
    s.fill.solid()
    s.fill.fore_color.rgb = fill
    s.line.fill.background()
    return s


def image_fit(slide, file, x, y, w, h, crop=False):
    iw, ih = Image.open(file).size
    if crop:
        pic = slide.shapes.add_picture(str(file), Inches(x), Inches(y),
                                       width=Inches(w), height=Inches(h))
        ar_img = iw / ih
        ar_box = w / h
        if ar_img > ar_box:
            frac = (1 - ar_box/ar_img)/2
            pic.crop_left = pic.crop_right = frac
        else:
            frac = (1 - ar_img/ar_box)/2
            pic.crop_top = pic.crop_bottom = frac
    else:
        scale = min(w/iw, h/ih)
        dw, dh = iw*scale, ih*scale
        pic = slide.shapes.add_picture(str(file), Inches(x+(w-dw)/2), Inches(y+(h-dh)/2),
                                       width=Inches(dw), height=Inches(dh))
    return pic


def base(title, section, no, notes):
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = WHITE
    text(s, .62, .32, 8.8, .25, section.upper(), 9, PURPLE, True)
    text(s, .62, .72, 12.05, .65, title, 30, NAVY, True)
    line(s, .62, 1.47, 12.7, 1.47)
    text(s, 12.22, 7.13, .45, .18, f"{no:02d}", 10, GRAY, align=PP_ALIGN.RIGHT)
    s.notes_slide.notes_text_frame.text = notes
    return s


def bullet(slide, x, y, title, body, accent=PURPLE, w=11.6):
    rect(slide, x, y+.08, .09, .58, accent)
    text(slide, x+.28, y, w, .36, title, 21, NAVY, True)
    text(slide, x+.28, y+.42, w, .56, body, 16, GRAY)


# 1 封面
s = prs.slides.add_slide(prs.slide_layouts[6])
s.background.fill.solid(); s.background.fill.fore_color.rgb = WHITE
rect(s, .65, 1.1, .12, 3.8, PURPLE)
text(s, 1.02, 1.18, 10.8, .36, "NLP 课程开题汇报", 15, PURPLE, True)
text(s, 1.02, 1.9, 10.9, 1.45, "NLP WhyLab", 42, NAVY, True)
text(s, 1.02, 3.43, 11.0, 1.15,
     "让学生根据真实运行结果，学会解释模型为什么这样工作", 24, GRAY)
line(s, 1.02, 5.55, 11.9, 5.55, LIGHT, 1.5)
text(s, 1.02, 5.82, 10.5, .55, "开题汇报  ·  原型演示  ·  后续 3.5 周计划", 16, PURPLE)
s.notes_slide.notes_text_frame.text = "建议 35 秒。开场只说两件事：我们做的是 NLP WhyLab；它要帮助学生解释自己的实验，而不是自动完成作业。今天会演示现有原型，并交代接下来 3.5 周的计划。"

# 2 问题
s = base("学生卡住的地方，往往在运行之后", "问题场景", 2,
         "建议 55 秒。举例：学生可以让大模型写出 Transformer 代码，但看到 padding mask 后仍不知道哪一列被遮挡、概率为什么变化，也不知道下一个对照该做什么。不要泛泛批评 AI，强调实验后的证据解释问题。")
text(s, .86, 1.92, 10.9, .65, "“代码跑通了，但我看不懂结果。”", 28, NAVY, True)
bullet(s, 1.0, 3.03, "现象不明确", "不知道该看注意力矩阵、预测概率，还是训练指标。", TEAL)
bullet(s, 1.0, 4.13, "原因说不清", "能复述定义，却不能用本次运行的数值解释变化。", PURPLE)
bullet(s, 1.0, 5.23, "下一步没方向", "没有提出只改一个条件的对照，也难以定位代码错误。", ORANGE)

# 3 定位
s = base("定位：围绕学生自己的实验提供引导", "项目定位", 3,
         "建议 60 秒。班里已有课程讲解 Agent 和出题 Agent。我们的独特输入是本次运行记录：文本、参数、张量、指标、代码检查结果。讲解、练习和 Agent 提示都围绕同一份证据。结论不是模型替学生写，仍由学生解释。")
text(s, .88, 1.95, 11.6, .6, "输入：当前文本、参数、代码与真实运行结果", 25, NAVY, True)
line(s, .9, 2.83, 12.3, 2.83, LIGHT, 2)
text(s, .94, 3.16, 5.2, .52, "课程讲解", 24, TEAL, True)
text(s, .94, 3.72, 5.0, 1.3, "结合当前运行结果，讲清相关知识。", 19, GRAY)
text(s, 6.7, 3.16, 5.2, .52, "针对性练习", 24, PURPLE, True)
text(s, 6.7, 3.72, 5.0, 1.3, "检查学生能否指出原因，再引导对照。", 19, GRAY)
rect(s, .88, 5.65, 11.62, .06, PURPLE)
text(s, .94, 5.98, 11.2, .68, "Agent 根据证据追问和提示，学生负责作出解释", 22, NAVY, True)

# 4 闭环
s = base("一节实验的完整路径", "教学方法", 4,
         "建议 65 秒。对应刚才认可的四个问题：改了什么、出现什么现象、为什么、如何验证。学生先预测，平台运行，显示证据；学生解释，程序核对关键判断，Agent 给线索；最后换文本或参数验证。这里的程序给事实，Agent 给引导。")
steps = [
    ("01", "先预测", "学生写下预期现象", TEAL),
    ("02", "改一个条件", "参数或核心代码", PURPLE),
    ("03", "读取证据", "张量、指标、预测", ORANGE),
    ("04", "解释原因", "指出关键数值", TEAL),
    ("05", "再次验证", "换输入或做对照", PURPLE),
]
for i,(n,head,sub,col) in enumerate(steps):
    x = .86 + i*2.48
    text(s, x, 2.35, 1.85, .8, n, 37, col, True)
    text(s, x, 3.28, 2.1, .45, head, 22, NAVY, True)
    text(s, x, 3.83, 2.05, .9, sub, 16, GRAY)
    if i < 4: line(s, x+2.0, 2.7, x+2.38, 2.7, LIGHT, 2.5)
line(s, .88, 5.38, 12.42, 5.38, LIGHT, 1.5)
text(s, .88, 5.77, 11.6, .82, "贯穿每一步的提问：改了什么？看到什么？为什么？怎么验证？", 23, NAVY, True)

# 5 原型
s = base("现有原型：Transformer 中文分类实验", "当前进度", 5,
         "建议 65 秒。明确当前只有 Transformer Encoder 中文三分类实验可运行。已经能输入示例或自定义短文本，做真实前向推理，观察字级 token、Embedding、注意力、Encoder、分类；另有训练参数、A/B 版本回放、代码练习与 Agent 引导。图是实际界面截图。")
image_fit(s, ASSETS/"main-new-theme.png", .75, 1.84, 8.0, 4.98, crop=True)
text(s, 9.05, 1.97, 3.37, .44, "目前可运行", 21, PURPLE, True)
text(s, 9.05, 2.56, 3.35, 3.28,
     "中文三分类推理\n逐步查看数据流\n核心代码练习\n训练参数与版本对照\n读取证据的 WhyLab 实验导师", 17, NAVY)
text(s, 9.05, 6.15, 3.28, .44, "其余模型仍在规划", 16, GRAY)

# 6 实机演示引导
s = base("现场演示：一个 Mask 错误如何被解释", "实机演示 约 3 分钟", 6,
         "建议 15 秒引入，然后切到浏览器演示约 3 分钟。路线：1 输入“外观好看但电池不耐用”，观察真实数据流，可点中“不”；2 打开 07 Padding Mask，先预测，提交故意写反但形状正确的条件 `padding_mask[:, None, None, :] == 1`，看程序指出哪个位置的遮挡不同，并在当前文本上对照 PAD 权重；3 如果演示时间允许，打开 08 两个预先训练好的版本比较指标。现场不启动新训练。网络不稳定时只演示本地证据，Agent 可用截图备用。")
text(s, .95, 2.02, 11.8, .52, "演示文本：外观好看但电池不耐用", 25, NAVY, True)
bullet(s, 1.0, 3.0, "先看真实数据流", "点一个字，追踪它进入注意力计算和分类的路径。", TEAL)
bullet(s, 1.0, 4.18, "再故意写错 Mask", "提交形状正确、语义相反的条件，观察程序指出的差异。", ORANGE)
bullet(s, 1.0, 5.36, "最后做对照", "比较 PAD 权重与预测概率，再问“结果为什么这样”。", PURPLE)

# 7 演示后的证据
s = base("演示中需要看见的证据", "结果与解释", 7,
         "建议 65 秒。演示后回到这页总结：网页中的结构图来自同一文本的 PyTorch 前向轨迹；代码题由本地程序核对；Agent 读取当前实验数值后提示。注意力权重变化不等于分类一定改变，也不能单凭它证明分类因果。不要把一次例子的现象说成普遍规律。")
image_fit(s, ASSETS/"graph-current-input-preview.png", .76, 1.8, 7.45, 4.95, crop=True)
text(s, 8.55, 2.05, 3.6, .48, "同一次运行", 22, PURPLE, True)
text(s, 8.55, 2.66, 3.6, 2.38,
     "输入文本与 token\n注意力矩阵与 Mask\nEncoder 表示\n分类概率", 18, NAVY)
line(s, 8.55, 5.13, 12.3, 5.13, LIGHT)
text(s, 8.55, 5.45, 3.62, 1.22, "权重变化需结合概率和对照解读，不能单独当作分类原因。", 17, GRAY)

# 8 技术逻辑
s = base("系统怎样保证反馈有根据", "实现方式", 8,
         "建议 65 秒。学生通过网页输入和做练习；服务端使用本地 PyTorch 跑模型和保存账号内版本；练习先由程序检查正确性；Agent 调用实验工具读取实际证据，再生成解释或提示。API 密钥只配置在服务端，不能写进前端。当前仍是本地演示系统，公开部署需要后续完善。")
items = [
    ("浏览器", "输入、观察、填写预测和解释", TEAL),
    ("本地 PyTorch", "推理、训练、张量记录、版本回放", PURPLE),
    ("程序检查", "核对核心代码与实验题的客观结果", ORANGE),
    ("WhyLab 实验导师", "读取工具结果，给下一步观察线索", TEAL),
]
for i,(h,b,c) in enumerate(items):
    x = .95 if i%2==0 else 6.65
    y = 2.08 if i<2 else 4.36
    rect(s, x, y+.05, .11, .87, c)
    text(s, x+.32, y, 4.8, .46, h, 23, NAVY, True)
    text(s, x+.32, y+.59, 4.7, .88, b, 18, GRAY)
text(s, .94, 6.43, 11.55, .33, "当前为本地原型；服务端部署和多人使用是后续交付工作。", 15, GRAY)

# 9 课程地图
s = base("课程实验地图：先扩展可验证的小实验", "后续范围", 9,
         "建议 70 秒。当前顶部选择器已经显示课程路线，只有 Transformer 可点击。接下来的优先顺序：N-gram 与 Add-One 同一节，BPE，再考虑 CBOW/Skip-gram 成对对照。Embedding 已可在 Transformer 过程里观察，独立实验待做。RNN/LSTM/BERT 是候选，不承诺在 3.5 周内全部完成。各模块共享教学流程，但证据形态不同。")
topics = [
    ("N-gram + Add-One", "计数、零概率、平滑前后对照", "优先"),
    ("BPE", "合并轨迹、切分与序列长度", "优先"),
    ("Embedding / Word2Vec", "ID 到向量、CBOW 与 Skip-gram 对照", "视进度"),
    ("Transformer Encoder", "前向轨迹、练习、训练版本回放", "已实现"),
    ("RNN / LSTM / BERT", "按课程大纲和时间选择", "候选"),
]
for i,(h,b,status) in enumerate(topics):
    y=1.91+i*.91
    text(s, .95, y, 3.35, .38, h, 18, NAVY, True)
    text(s, 4.43, y, 6.55, .52, b, 16, GRAY)
    text(s, 11.15, y, 1.16, .32, status, 14, PURPLE if status=="已实现" else GRAY, True, align=PP_ALIGN.RIGHT)
    if i<4: line(s, .95, y+.69, 12.34, y+.69, LIGHT)
text(s, .95, 6.66, 11.8, .35, "各实验共用“预测—运行—证据—解释—再验证”，计算与数据按主题分别实现。", 15, PURPLE)

# 10 排期与验收
s = base("未来 3.5 周的交付与验收", "开发计划", 10,
         "建议 85 秒。第一周稳固当前原型和演示路径，让一两个新手试走完整闭环；第二周做 N-gram 与 Add-One 的完整实验；第三周做 BPE，若时间允许补 Word2Vec 对照；最后半周修缺陷、整理部署和测试记录。验收不以页面数量或模型数量为主，而以学生能否独立定位错误、引用一个真实数值、提出对照为主。目标测试人数 5 到 10 人，开题时尚无结果，不要报告虚构提升。")
weeks = [
    ("第 1 周", "现有 Transformer 流程收束与试用"),
    ("第 2 周", "N-gram + Add-One 完整实验"),
    ("第 3 周", "BPE 实验；Word2Vec 视进度补充"),
    ("最后半周", "修缺陷、交付、记录试用结果"),
]
for i,(a,b) in enumerate(weeks):
    y=1.95+i*.93
    text(s, .95, y, 2.12, .42, a, 20, PURPLE, True)
    text(s, 3.18, y, 8.73, .5, b, 19, NAVY)
    if i<3: line(s, .95, y+.68, 12.3, y+.68, LIGHT)
line(s, .95, 5.9, 12.3, 5.9, PURPLE, 1.5)
text(s, .95, 6.16, 11.6, .76, "验收：学生能独立定位错误，引用真实证据解释，并提出下一步对照。", 20, NAVY, True)

prs.save(OUT)
print(OUT)
