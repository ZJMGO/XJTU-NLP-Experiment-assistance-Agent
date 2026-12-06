"""Render the course report with ReportLab and the Windows SimSun / SimHei fonts.

PDF regeneration requires ReportLab (tested with 4.4.9). Install it with
python -m pip install reportlab==4.4.9 in the document-building environment.
From the repository root, run python -X utf8 presentations/报告源文件/生成报告.py.
The Markdown is the source of the printed text, tables, references and figures.
"""
from __future__ import annotations

import re
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, Frame, Image, KeepTogether, PageBreak, PageTemplate,
    Paragraph, Spacer, Table, TableStyle,
)

SOURCE = Path(__file__).resolve().with_name("课程大作业报告.md")
OUTPUT = SOURCE.parent.parent / SOURCE.with_suffix(".pdf").name
FONT_DIR = Path("C:/Windows/Fonts")
pdfmetrics.registerFont(TTFont("Song", str(FONT_DIR / "simsun.ttc"), subfontIndex=0))
pdfmetrics.registerFont(TTFont("Hei", str(FONT_DIR / "simhei.ttf")))
pdfmetrics.registerFontFamily("Song", normal="Song", bold="Hei", italic="Song", boldItalic="Hei")

NAVY = colors.HexColor("#163047")
TEAL = colors.HexColor("#09665E")
INK = colors.HexColor("#233341")
MUTED = colors.HexColor("#465C66")
LIGHT = colors.HexColor("#EFF5F3")
RULE = colors.HexColor("#B8CDCA")
WIDTH = A4[0] - 40 * mm


def style(name, font, size, leading, color=INK, **kwargs):
    return ParagraphStyle(name, fontName=font, fontSize=size, leading=leading,
                          textColor=color, wordWrap="CJK", **kwargs)


styles = {
    "title": style("title", "Hei", 23, 31, NAVY, spaceAfter=5),
    "subtitle": style("subtitle", "Hei", 12, 19, TEAL, spaceAfter=8),
    "h2": style("h2", "Hei", 16.5, 24, NAVY, spaceAfter=11, keepWithNext=True),
    "h3": style("h3", "Hei", 12, 19, TEAL, spaceBefore=5, spaceAfter=6, keepWithNext=True),
    "section-opening": style("section-opening", "Hei", 15, 23, NAVY, spaceAfter=10, keepWithNext=True),
    "body": style("body", "Song", 11, 18.2, spaceAfter=8),
    "meta": style("meta", "Song", 9.3, 15, MUTED, spaceAfter=8),
    "cell": style("cell", "Song", 9.5, 14),
    "head": style("head", "Hei", 9.5, 14, colors.white),
    "code": style("code", "Song", 10, 16, NAVY),
    "caption": style("caption", "Song", 9, 14, MUTED, alignment=TA_CENTER),
    "ref": style("reference", "Song", 10, 16, spaceAfter=8),
}


def inline(text: str) -> str:
    text = escape(text)
    text = re.sub(r"`([^`]+)`", r'<font color="#184E55">\1</font>', text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    return re.sub(
        r"\[([^\]]+)\]\((https?://[^)]+)\)",
        lambda m: f'<link href={quoteattr(m[2])} color="#09665E"><u>{m[1]}</u></link>', text,
    )


def para(text, kind="body"):
    return Paragraph(inline(text), styles[kind])


def figure(caption: str, target: str) -> KeepTogether:
    path = SOURCE.parent / target
    w, h = ImageReader(str(path)).getSize()
    scale = min(WIDTH / w, 225 / h)
    picture = Image(str(path), width=w * scale, height=h * scale, hAlign="CENTER")
    return KeepTogether([Spacer(1, 2), picture, Spacer(1, 4),
                         para(caption, "caption"), Spacer(1, 10)])


def make_table(rows):
    widths_by_header = {
        "入口": [.23, .77], "想观察的现象": [.34, .66],
        "学生操作": [.23, .36, .41], "指导课程": [.245, .40, .355],
        "上下文和下一字": [.26, .29, .225, .225],
        "本句观测量": [.50, .25, .25], "解码方法": [.20, .38, .42],
        "本次运行的观测量": [.54, .23, .23],
        "句组": [.10, .53, .15, .22],
        "读到“研究”时的自然对数得分": [.56, .22, .22],
        "训练设置": [.40, .30, .30],
        "日期及记录": [.24, .40, .36], "想核对什么": [.29, .71],
    }
    n = len(rows[0])
    widths = widths_by_header.get(rows[0][0], [1 / n] * n)
    data = [[para(cell, "head" if i == 0 else "cell") for cell in row]
            for i, row in enumerate(rows)]
    table = Table(data, colWidths=[WIDTH * w for w in widths], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LINEBELOW", (0, -1), (-1, -1), .6, RULE),
    ]))
    table.spaceBefore, table.spaceAfter = 3, 11
    return table


def page_decoration(canvas, doc):
    canvas.saveState()
    width, height = A4
    canvas.setFillColor(TEAL)
    canvas.rect(20*mm, height-14*mm, 16*mm, 1.2*mm, fill=1, stroke=0)
    canvas.setFillColor(MUTED)
    canvas.setFont("Hei", 8)
    canvas.drawString(39*mm, height-14*mm+1, "NLP WhyLab　/　平台功能介绍")
    canvas.setStrokeColor(RULE)
    canvas.setLineWidth(.5)
    canvas.line(20*mm, 16*mm, width-20*mm, 16*mm)
    canvas.setFont("Song", 8.5)
    canvas.drawRightString(width-20*mm, 11*mm, str(doc.page))
    canvas.restoreState()


class ReportTemplate(BaseDocTemplate):
    def afterFlowable(self, flowable):
        if not isinstance(flowable, Paragraph):
            return
        title = flowable.getPlainText()
        if flowable.style.name in {"title", "h2"}:
            level = 0
        elif flowable.style.name in {"h3", "section-opening"} and re.match(r"\d+\.\d+", title):
            level = 1
        else:
            return
        anchor = f"section-{self.seq.nextf('report-heading')}"
        self.canv.bookmarkHorizontalAbsolute(anchor, self.frame._y + flowable.height)
        self.canv.addOutlineEntry(title, anchor, level=level, closed=False)


def main():
    lines = SOURCE.read_text(encoding="utf-8").splitlines()
    story = []
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        i += 1
        if not line:
            continue
        if line == "<!-- pagebreak -->":
            story.append(PageBreak())
        elif match := re.fullmatch(r"!\[(.+)\]\((.+)\)", line):
            story.append(figure(match[1], match[2]))
        elif line.startswith("```"):
            code = []
            while i < len(lines) and not lines[i].startswith("```"):
                code.append(escape(lines[i]))
                i += 1
            i += 1
            block = Table([[Paragraph("<br/>".join(code), styles["code"])]], colWidths=[WIDTH])
            block.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), LIGHT),
                                        ("BOX", (0, 0), (-1, -1), .5, RULE),
                                        ("LEFTPADDING", (0, 0), (-1, -1), 10),
                                        ("TOPPADDING", (0, 0), (-1, -1), 8),
                                        ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
            story.extend([block, Spacer(1, 9)])
        elif line.startswith("|"):
            rows = []
            i -= 1
            while i < len(lines) and lines[i].startswith("|"):
                cells = [s.strip() for s in lines[i].strip("|").split("|")]
                if not all(re.fullmatch(r":?-+:?", c) for c in cells):
                    rows.append(cells)
                i += 1
            story.append(make_table(rows))
        elif line.startswith("# "):
            story.append(para(line[2:], "title"))
        elif line.startswith("## "):
            story.append(para(line[3:], "subtitle" if "书面报告" in line else "h2"))
        elif line.startswith("### "):
            kind = "section-opening" if story and isinstance(story[-1], PageBreak) else "h3"
            story.append(para(line[4:], kind))
        else:
            kind = "ref" if re.match(r"\[\d+\]", line) else "meta" if line.startswith("**实验记录**") else "body"
            story.append(para(line, kind))
    doc = ReportTemplate(str(OUTPUT), pagesize=A4, leftMargin=20*mm, rightMargin=20*mm,
                          topMargin=23*mm, bottomMargin=22*mm, title=lines[0][2:],
                          author="NLP WhyLab", subject="自然语言处理实验平台功能介绍")
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height,
                  leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
    doc.addPageTemplates([PageTemplate(id="report", frames=[frame], onPage=page_decoration)])
    doc.build(story)
    print(OUTPUT)


if __name__ == "__main__":
    main()
