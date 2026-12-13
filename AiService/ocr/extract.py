import os, sys, json, re, difflib, glob, contextlib, warnings
os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
os.environ.setdefault("GLOG_minloglevel", "2")
warnings.filterwarnings("ignore")
import cv2


@contextlib.contextmanager
def quiet():
    """Hide paddle's startup noise. Python-level only: redirecting the OS stderr handle
    makes the process exit silently in an interactive Windows console."""
    if os.environ.get("EXTRACT_VERBOSE"):
        yield; return
    import io, subprocess
    real_check_output = subprocess.check_output

    def check_output(cmd, *a, **kw):  # paddle runs `where ccache`, which prints "Information : impossible..."
        if isinstance(cmd, list) and cmd[-1:] == ["ccache"]:
            kw["stderr"] = subprocess.DEVNULL
        return real_check_output(cmd, *a, **kw)

    subprocess.check_output = check_output
    try:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            yield
    finally:
        subprocess.check_output = real_check_output


# Copie de extract.py du TP (cin-recto-v2) pour l'image Docker : le chemin des poids YOLO vient de
# CIN_MODEL_PATH, sinon best.pt (poids entraînés runs/detect/runs/cin-3) à côté de ce fichier.
MODEL_PATH = os.getenv("CIN_MODEL_PATH") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "best.pt")

with quiet():
    from ultralytics import YOLO
    from paddleocr import TextRecognition
    model = YOLO(MODEL_PATH)
    # YOLO already crops each field to one text line, so we only need recognition (no text detection).
    rec_ar = TextRecognition(model_name="arabic_PP-OCRv5_mobile_rec")  # Arabic names, places, month
    rec_en = TextRecognition(model_name="en_PP-OCRv5_mobile_rec")      # Western digits (day / year)

# Month names as printed on the Tunisian CIN
MONTHS = ["جانفي", "فيفري", "مارس", "أفريل", "ماي", "جوان",
          "جويلية", "أوت", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]
AR_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")


def ocr(rec, img):
    return rec.predict(img)[0]["rec_text"].strip()


def norm_ar(s):
    s = re.sub(r"[\u064B-\u0652\u0640]", "", s)        # drop harakat / tatweel
    return re.sub("[أإآ]", "ا", s)


def split_date(crop):
    """Cut a date line into 3 pieces (left, middle, right) at its two widest blank column gaps."""
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    _, bw = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    rows = bw.sum(1) / 255
    ys = (rows > 0.25 * rows.max()).nonzero()[0]        # main text line (ignores bleed from the line above)
    y1, y2 = ys.min(), ys.max() + 1
    cols = (bw[y1:y2] > 0).sum(0) > 0
    xs = cols.nonzero()[0]
    gaps, start = [], None                               # (width, start, end) of blank column runs inside the text
    for x in range(xs.min(), xs.max() + 1):
        if not cols[x] and start is None:
            start = x
        elif cols[x] and start is not None:
            gaps.append((x - start, start, x)); start = None
    if len(gaps) < 2:
        return None
    (_, a0, a1), (_, b0, b1) = sorted(sorted(gaps, reverse=True)[:2], key=lambda g: g[1])
    pad = max(2, (y2 - y1) // 4)
    Y1, Y2 = max(y1 - pad, 0), y2 + pad
    return crop[Y1:Y2, :a0 + pad], crop[Y1:Y2, a1 - pad:b0 + pad], crop[Y1:Y2, b1 - pad:]


def edge_crops(crop):
    """Candidate year (left edge) and day (right edge) crops, sized from the text height."""
    gray = cv2.medianBlur(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY), 3)
    _, bw = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    rows = bw.sum(1) / 255
    ys = (rows > 0.4 * rows.max()).nonzero()[0]
    y1, y2 = ys.min(), ys.max() + 1
    th = y2 - y1
    xs = ((bw[y1:y2] > 0).sum(0) > max(2, th // 6)).nonzero()[0]
    x1, x2 = xs.min(), xs.max() + 1
    pad = max(2, th // 3)
    Y1, Y2 = max(y1 - pad, 0), y2 + pad
    years = [crop[Y1:Y2, max(x1 - pad, 0):int(x1 + k * th)] for k in (2.4, 2.1, 2.8)]
    days = [crop[Y1:Y2, int(x2 - k * th):x2 + pad] for k in (1.3, 1.1, 1.6)]
    return years, days


def find_year(img):
    m = re.search(r"(19|20)\d\d", ocr(rec_en, img).replace(" ", ""))
    return m.group(0) if m else None


def find_day(img):
    d = re.sub(r"\D", "", ocr(rec_en, img))[-2:]
    return d if d and 1 <= int(d) <= 31 else None


def read_date(crop):
    # Layout (RTL):  YEAR  month  DAY   ->  year is at the left edge, day at the right edge
    year_cands, day_cands = [], []
    parts = split_date(crop)
    if parts:
        year_cands.append(parts[0]); day_cands.append(parts[2])
    try:
        ys, ds = edge_crops(crop)
        year_cands += ys; day_cands += ds
    except ValueError:
        pass
    year = next((y for y in map(find_year, year_cands) if y), None)
    day = next((d for d in map(find_day, day_cands) if d), None)

    ar = ocr(rec_ar, crop).translate(AR_DIGITS)
    nums = re.findall(r"\d+", ar)
    if year is None:
        year = next((n for n in nums if re.fullmatch(r"(19|20)\d\d", n)), None)
    if day is None:
        day = next((n for n in nums if len(n) <= 2), None)

    month = None
    for tok in re.findall(r"[\u0600-\u06FF]+", ar):
        hit = difflib.get_close_matches(norm_ar(tok), [norm_ar(m) for m in MONTHS], n=1, cutoff=0.5)
        if hit:
            month = [norm_ar(m) for m in MONTHS].index(hit[0]) + 1
            break

    if day and month and year:
        return f"{int(day):02d}/{month:02d}/{year}"
    return ar  # fall back to raw text if something is missing


def read_field(name, crop):
    if name == "date":
        return read_date(crop)
    text = ocr(rec_ar, crop)
    if name == "num":
        return re.sub(r"\D", "", text.translate(AR_DIGITS))
    return re.sub(r"[\u064B-\u0652]", "", text)  # strip stray harakat (e.g. "بنتّ")


def extract(path, pad=6):
    img = cv2.imread(path)
    if img is None:
        raise FileNotFoundError(path)
    h, w = img.shape[:2]
    result = model(img, conf=0.4, verbose=False)[0]

    best = {}  # best-confidence box per class
    for box in result.boxes:
        name = model.names[int(box.cls)]
        conf = float(box.conf)
        if name == "Cin_recto":
            continue
        if name not in best or conf > best[name][0]:
            best[name] = (conf, tuple(map(int, box.xyxy[0])))

    data = {}
    for name, (conf, (x1, y1, x2, y2)) in best.items():
        x1, y1 = max(x1 - pad, 0), max(y1 - pad, 0)
        x2, y2 = min(x2 + pad, w), min(y2 + pad, h)
        data[name] = read_field(name, img[y1:y2, x1:x2])
    return data


if __name__ == "__main__":
    # Usage:  python extract.py <image|folder> [more images/folders...] [-o result.json]
    # Models load once (~7 s), then each card takes ~0.5 s, so pass many images in one run.
    args, out_path = sys.argv[1:], None
    if "-o" in args:
        i = args.index("-o"); out_path = args[i + 1]; del args[i:i + 2]
    paths = []
    for a in args:
        if os.path.isdir(a):
            paths += sorted(p for ext in ("jpg", "jpeg", "png") for p in glob.glob(os.path.join(a, f"*.{ext}")))
        else:
            paths += sorted(glob.glob(a)) or [a]
    if not paths:
        sys.exit("usage: python extract.py <image|folder> [...] [-o result.json]")

    sys.stdout.reconfigure(encoding="utf-8")
    results = {}
    for p in paths:
        results[os.path.basename(p)] = extract(p)
        if len(paths) > 1:
            print(os.path.basename(p), json.dumps(results[os.path.basename(p)], ensure_ascii=False))
    out = results if len(paths) > 1 else results[os.path.basename(paths[0])]
    text = json.dumps(out, ensure_ascii=False, indent=2)
    if len(paths) == 1:
        print(text)
    if out_path:  # open this file in VS Code to see the Arabic displayed correctly
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"saved -> {out_path}")
