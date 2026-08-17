from pathlib import Path

p = Path("src/components/BatchPrintPanel.tsx")
s = p.read_text(encoding="utf-8")
start = s.find('      <section className="data-section" id="print-form">')
if start < 0:
    raise SystemExit("start not found")
idx = s.find("{codeGate ? (", start)
if idx < 0:
    raise SystemExit("gate not found")
close = s.rfind("</section>", start, idx)
if close < 0:
    raise SystemExit("close not found")
end = close + len("</section>")
while end < len(s) and s[end] in "\r\n":
    end += 1
block = s[start:end]
s2 = s[:start] + s[end:]
anchor = '      <section className="print-control">'
ai = s2.find(anchor)
if ai < 0:
    raise SystemExit("anchor not found")
s2 = s2[:ai] + block + s2[ai:]
p.write_text(s2, encoding="utf-8")
for i, line in enumerate(s2.splitlines(), 1):
    if (
        'id="print-form"' in line
        or 'className="print-control">' in line
        or "{codeGate ? (" in line
    ):
        print(f"{i}: {line.strip()[:70]}")
print("OK")
