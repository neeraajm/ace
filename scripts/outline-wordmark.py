#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Neeraj M
# SPDX-License-Identifier: AGPL-3.0-only
"""Extracts outlined SVG path data for ACE wordmarks and lockups from the local
Zalando Sans Expanded variable font asset using fontTools.
"""

import glob
import json
import os
import sys
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


def find_zalando_font(repo_root: str, word: str) -> str:
    candidates = sorted(
        glob.glob(os.path.join(repo_root, "apps/web/.next/static/media/*.woff2"))
        + glob.glob(os.path.join(repo_root, "apps/web/.next/dev/static/media/*.woff2"))
    )
    for path in candidates:
        try:
            font = TTFont(path)
            names = {r.nameID: r.toUnicode() for r in font["name"].names}
            family = names.get(1, "")
            cmap = font.getBestCmap() or {}
            if "Zalando Sans Expanded" in family and all(
                ord(ch) in cmap for ch in word
            ):
                return path
        except Exception:
            continue
    raise FileNotFoundError(
        "Unable to locate local Zalando Sans Expanded font asset in apps/web/.next/**/static/media/*.woff2. "
        "Run 'npm run build' first so Next.js fetches/caches the canonical font."
    )


def get_kern_adjustments(font: TTFont, glyph_names: list[str]) -> list[int]:
    adjustments = [0] * max(0, len(glyph_names) - 1)
    if "GPOS" not in font or not font["GPOS"].table.FeatureList:
        return adjustments

    lookup_indices: list[int] = []
    for rec in font["GPOS"].table.FeatureList.FeatureRecord:
        if rec.FeatureTag == "kern":
            lookup_indices.extend(rec.Feature.LookupListIndex)

    lookups = font["GPOS"].table.LookupList.Lookup
    for i, (g1, g2) in enumerate(zip(glyph_names, glyph_names[1:])):
        total = 0
        for li in lookup_indices:
            lu = lookups[li]
            subtables = lu.SubTable
            if lu.LookupType == 9:
                subtables = [
                    st.SubTable for st in subtables if st.ExtensionLookupType == 2
                ]
            elif lu.LookupType != 2:
                continue
            for st in subtables:
                if not st.Coverage or g1 not in st.Coverage.glyphs:
                    continue
                if st.Format == 1:
                    idx = st.Coverage.glyphs.index(g1)
                    for pvr in st.PairSet[idx].PairValueRecord:
                        if pvr.SecondGlyph == g2 and pvr.Value1 and pvr.Value1.XAdvance:
                            total += pvr.Value1.XAdvance
                elif st.Format == 2:
                    c1 = st.ClassDef1.classDefs.get(g1, 0)
                    c2 = st.ClassDef2.classDefs.get(g2, 0)
                    val = st.Class1Record[c1].Class2Record[c2].Value1
                    if val and val.XAdvance:
                        total += val.XAdvance
        adjustments[i] = total
    return adjustments


def main() -> None:
    repo_root = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()
    word = sys.argv[2] if len(sys.argv) > 2 else "ACE"
    weight = int(sys.argv[3]) if len(sys.argv) > 3 else 700
    tracking_em = float(sys.argv[4]) if len(sys.argv) > 4 else -0.025

    font_path = find_zalando_font(repo_root, word)
    base_font = TTFont(font_path)
    inst = instantiateVariableFont(base_font, {"wght": weight})
    upem = inst["head"].unitsPerEm
    cap_height = getattr(inst["OS/2"], "sCapHeight", 714)
    cmap = inst.getBestCmap()
    hmtx = inst["hmtx"]
    glyph_set = inst.getGlyphSet()

    glyph_names = [cmap[ord(ch)] for ch in word]
    kerns = get_kern_adjustments(inst, glyph_names)
    tracking_units = tracking_em * upem

    cursor_x = 0.0
    combined_commands: list[str] = []
    min_x = float("inf")
    min_y = float("inf")
    max_x = float("-inf")
    max_y = float("-inf")

    for idx, gname in enumerate(glyph_names):
        svg_pen = SVGPathPen(glyph_set)
        bounds_pen = BoundsPen(glyph_set)
        # Font Y increases upward; SVG Y increases downward. Keep in font Y-up
        # space normalized to EM=1 and let outer <g transform> scale/flip cleanly.
        t_svg = TransformPen(svg_pen, (1, 0, 0, -1, cursor_x, 0))
        t_bounds = TransformPen(bounds_pen, (1, 0, 0, -1, cursor_x, 0))
        glyph_set[gname].draw(t_svg)
        glyph_set[gname].draw(t_bounds)

        cmds = svg_pen.getCommands()
        if cmds:
            combined_commands.append(cmds)
        if bounds_pen.bounds is not None:
            bx0, by0, bx1, by1 = bounds_pen.bounds
            min_x = min(min_x, bx0)
            min_y = min(min_y, by0)
            max_x = max(max_x, bx1)
            max_y = max(max_y, by1)

        adv = hmtx[gname][0]
        kern = kerns[idx] if idx < len(kerns) else 0
        cursor_x += adv + kern + (tracking_units if idx < len(glyph_names) - 1 else 0.0)

    print(
        json.dumps(
            {
                "fontFamily": "Zalando Sans Expanded",
                "weight": weight,
                "upem": upem,
                "capHeight": cap_height,
                "totalAdvance": cursor_x,
                "bounds": {
                    "minX": min_x,
                    "minY": min_y,
                    "maxX": max_x,
                    "maxY": max_y,
                },
                "pathD": "".join(combined_commands),
            }
        )
    )


if __name__ == "__main__":
    main()
