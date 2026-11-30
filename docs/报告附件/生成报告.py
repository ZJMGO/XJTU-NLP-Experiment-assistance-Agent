"""Build the editable Markdown report into its submission PDF with ReportLab.

Usage: python -X utf8 docs/报告附件/生成报告.py
Dependencies: reportlab; Windows SimSun and SimHei TrueType fonts.
The experiment itself only needs the project's core Python environment.
"""
from __future__ import annotations

import re
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.graphics.shapes import Drawing, Line, Polygon, Rect, String
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, Frame, KeepTogether, PageBreak, PageTemplate,
    Paragraph, Spacer, Table, TableStyle,
)

DOCS = Path(__file__).resolve().parents[1]
SOURCE = DOCS / "课程大作业报告.md"
OUTPUT = DOCS / "课程大作业报告.pdf"
FONT_DIR = Path("C:/Windows/Fonts")
pdfmetrics.registerFont(TTFont("Song", str(FONT_DIR / "simsun.ttc"), subfontIndex=0))
pdfmetrics.registerFont(TTFont("Hei", str(FONT_DIR / "simhei.ttf")))
pdfmetrics.registerFontFamily("Song", normal="Song", bold="Hei", italic="Song", boldItalic="Hei")

NAVY = colors.HexColor("#163047")
TEAL = colors.HexColor("#087F83")
INK = colors.HexColor("#233341")
MUTED = colors.HexColor("#5A6B78")
LIGHT = colors.HexColor("#EEF5F6")
WIDTH = A4[0] - 40 * mm

styles = {
    "title": ParagraphStyle("title", fontName="Hei", fontSize=22, leading=31,
                            textColor=NAVY, spaceAfter=11, wordWrap="CJK"),
    "subtitle": ParagraphStyle("subtitle", fontName="Hei", fontSize=12, leading=19,
                               textColor=TEAL, spaceAfter=15, wordWrap="CJK"),
    "h2": ParagraphStyle("h2", fontName="Hei", fontSize=16.5, leading=24,
                         textColor=NAVY, spaceBefore=1, spaceAfter=14,
                         keepWithNext=True, wordWrap="CJK"),
    "h3": ParagraphStyle("h3", fontName="Hei", fontSize=11.9, leading=19,
                         textColor=TEAL, spaceBefore=10, spaceAfter=7,
                         keepWithNext=True, wordWrap="CJK"),
    "body": ParagraphStyle("body", fontName="Song", fontSize=10.4, leading=17.5,
                           textColor=INK, spaceAfter=8, wordWrap="CJK", splitLongWords=True),
    "meta": ParagraphStyle("meta", fontName="Song", fontSize=9.6, leading=16,
                           textColor=MUTED, spaceAfter=7, wordWrap="CJK"),
    "cell": ParagraphStyle("cell", fontName="Song", fontSize=9.15, leading=14.3,
                           textColor=INK, wordWrap="CJK"),
    "th": ParagraphStyle("th", fontName="Hei", fontSize=9.2, leading=14.3,
                         textColor=colors.white, wordWrap="CJK"),
    "code": ParagraphStyle("code", fontName="Song", fontSize=8.8, leading=14.8,
                           textColor=NAVY, wordWrap="CJK", spaceAfter=0),
    "refs": ParagraphStyle("refs", fontName="Song", fontSize=9.3, leading=15.4,
                           textColor=INK, spaceAfter=9, wordWrap="CJK", splitLongWords=True),
}


def inline(text: str) -> str:
    text = escape(text)
    text = re.sub(r"`([^`]+)`", r'<font color="#1C596C">\1</font>', text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    return text


def paragraph(text: str, kind: str = "body") -> Paragraph:
    return Paragraph(inline(text), styles[kind])


def architecture() -> Drawing:
    width = WIDTH
    d = Drawing(width, 122)
    box_w = (width - 44) / 3
    xs = [0, box_w + 22, 2 * (box_w + 22)]
    top, bottom, box_h = 77, 20, 35
    labels = [("学习前端", "操作、取证与报告"), ("课程状态与 HTTP", "身份、步骤与输入约束"),
              ("模型计算工具", "真实数值与 trace"), ("账号记录", "进度、档案与版本"),
              ("程序核对", "真实证据、容差与摘要"), ("可选语言模型", "基于证据的追问与提示")]
    for i, (title, detail) in enumerate(labels):
        x = xs[i % 3]
        y = top if i < 3 else bottom
        d.add(Rect(x, y, box_w, box_h, rx=5, ry=5, fillColor=LIGHT,
                   strokeColor=colors.HexColor("#BAD4D8"), strokeWidth=0.7))
        d.add(String(x + box_w / 2, y + 21, title, fontName="Hei", fontSize=9.4,
                     textAnchor="middle", fillColor=NAVY))
        d.add(String(x + box_w / 2, y + 8, detail, fontName="Song", fontSize=8,
                     textAnchor="middle", fillColor=MUTED))
    def arrow(x1: float, y1: float, x2: float, y2: float) -> None:
        from math import atan2, cos, sin, pi
        d.add(Line(x1, y1, x2, y2, strokeColor=TEAL, strokeWidth=1))
        angle = atan2(y2-y1, x2-x1)
        points = [x2, y2, x2-5*cos(angle-pi/7), y2-5*sin(angle-pi/7),
                  x2-5*cos(angle+pi/7), y2-5*sin(angle+pi/7)]
        d.add(Polygon(points, strokeColor=TEAL, fillColor=TEAL))
    arrow(xs[0]+box_w+2, top+17.5, xs[1]-3, top+17.5)
    arrow(xs[1]+box_w+2, top+17.5, xs[2]-3, top+17.5)
    arrow(xs[1]+box_w/2, top-2, xs[1]+box_w/2, bottom+box_h+3)
    arrow(xs[2]+box_w/2, top-2, xs[1]+box_w-10, bottom+box_h+3)
    arrow(xs[1]-2, bottom+17.5, xs[0]+box_w+3, bottom+17.5)
    arrow(xs[1]+box_w+2, bottom+17.5, xs[2]-3, bottom+17.5)
    d.add(String(width/2, 2, "图 1  数值来自模型工具；导师围绕已核验证据提供引导。",
                 fontName="Song", fontSize=8.2, textAnchor="middle", fillColor=MUTED))
    return d


def make_table(rows: list[list[str]]) -> Table:
    count = len(rows[0])
    ratios = {2: [0.32, 0.68], 3: [0.27, 0.36, 0.37], 4: [0.29, 0.29, 0.21, 0.21]}[count]
    if rows[0][0] == "层次":
        ratios = [0.18, 0.35, 0.47]
    elif rows[0][0] == "指标":
        ratios = [0.40, 0.29, 0.31]
    elif rows[0][0] == "正式课程":
        ratios = [0.27, 0.38, 0.35]
    elif rows[0][0] == "方法":
        ratios = [0.20, 0.42, 0.38]
    elif rows[0][0] == "取证位置":
        ratios = [0.24, 0.38, 0.38]
    data = [[paragraph(cell, "th" if r == 0 else "cell") for cell in row]
            for r, row in enumerate(rows)]
    table = Table(data, colWidths=[WIDTH*r for r in ratios], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT]),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, -1), (-1, -1), 0.6, colors.HexColor("#C5D8DD")),
    ]))
    table.spaceBefore, table.spaceAfter = 5, 11
    return table


def page_decoration(canvas, doc) -> None:
    canvas.saveState()
    width, height = A4
    canvas.setFillColor(TEAL)
    canvas.rect(20*mm, height-14*mm, 16*mm, 1.2*mm, fill=1, stroke=0)
    canvas.setFont("Hei", 8)
    canvas.setFillColor(MUTED)
    canvas.drawString(39*mm, height-14*mm+1, "NLP WhyLab  |  自然语言处理课程大作业")
    canvas.setStrokeColor(colors.HexColor("#D6E2E6"))
    canvas.setLineWidth(0.5)
    canvas.line(20*mm, 16*mm, width-20*mm, 16*mm)
    canvas.setFont("Song", 8)
    canvas.drawString(20*mm, 11*mm, "确定性实验 536111a  ·  2026-11-30")
    canvas.drawRightString(width-20*mm, 11*mm, f"{doc.page}")
    canvas.restoreState()


def main() -> None:
    source = SOURCE.read_text(encoding="utf-8").splitlines()
    story = []
    i = 0
    while i < len(source):
        line = source[i].strip()
        if not line:
            i += 1
            continue
        if line == "<!-- pagebreak -->":
            story.append(PageBreak()); i += 1; continue
        if line == "<!-- architecture -->":
            story.extend([architecture(), Spacer(1, 9)]); i += 1; continue
        if line.startswith("```"):
            code = []
            i += 1
            while i < len(source) and not source[i].startswith("```"):
                code.append(source[i]); i += 1
            block = Table([[Paragraph("<br/>".join(escape(x) for x in code), styles["code"])]],
                          colWidths=[WIDTH])
            block.setStyle(TableStyle([("BACKGROUND", (0,0), (-1,-1), LIGHT),
                                       ("BOX", (0,0), (-1,-1), 0.5, colors.HexColor("#C5D8DD")),
                                       ("LEFTPADDING", (0,0), (-1,-1), 10),
                                       ("RIGHTPADDING", (0,0), (-1,-1), 10),
                                       ("TOPPADDING", (0,0), (-1,-1), 8),
                                       ("BOTTOMPADDING", (0,0), (-1,-1), 8)]))
            story.extend([block, Spacer(1, 9)]); i += 1; continue
        if line.startswith("|"):
            rows = []
            while i < len(source) and source[i].strip().startswith("|"):
                cells = [x.strip() for x in source[i].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-+:?", x or " ") for x in cells):
                    rows.append(cells)
                i += 1
            story.append(make_table(rows)); continue
        if line.startswith("# "):
            title = inline(line[2:])
            if title.startswith("NLP WhyLab："):
                title = '<font size="26">NLP WhyLab</font><br/><font size="19">' + title.split("：", 1)[1] + "</font>"
            story.append(Paragraph(title, styles["title"])); i += 1; continue
        if line.startswith("## "):
            kind = "subtitle" if "书面报告" in line else "h2"
            story.append(paragraph(line[3:], kind)); i += 1; continue
        if line.startswith("### "):
            story.append(paragraph(line[4:], "h3")); i += 1; continue
        para_lines = [line]
        i += 1
        while i < len(source) and source[i].strip() and not source[i].startswith(("#", "|", "```", "<!--")):
            para_lines.append(source[i].strip()); i += 1
        kind = "refs" if re.match(r"\[\d+\]", line) else "meta" if line.startswith("**") and "：" in line and len(line)<100 else "body"
        text = "<br/>".join(inline(x) for x in para_lines)
        story.append(Paragraph(text, styles[kind]))
    doc = BaseDocTemplate(str(OUTPUT), pagesize=A4, leftMargin=20*mm, rightMargin=20*mm,
                          topMargin=23*mm, bottomMargin=22*mm,
                          title="NLP WhyLab：面向自然语言处理实验的助学智能体",
                          author="", subject="自然语言处理课程大作业书面报告")
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height,
                  leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="report", frames=[frame], onPage=page_decoration)])
    doc.build(story)
    print(OUTPUT)


if __name__ == "__main__":
    main()
