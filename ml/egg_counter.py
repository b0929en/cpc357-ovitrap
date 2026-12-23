"""Modest egg counter for photos of a wooden ovitrap stick (only the stick region is used).

Pipeline
1. Segment the stick from the green wall (HSV) and keep the largest component.
2. Erode the mask to drop the edges, shadows and the black reference marks' surroundings.
3. Black top-hat finds small dark specks on the wood. Count specks at several contrast levels.
4. A small regression, calibrated on labelled photos, turns the speck features into an egg count.
5. The result carries a wide range taken from cross-validation, and large estimates are flagged for manual review.

Usage
  python ml/egg_counter.py evaluate     # 5-fold cross-validation on data-2, writes ml/egg_counter_cv.csv
  python ml/egg_counter.py fit          # fit on all of data-2, writes ml/egg_counter_model.json
  python ml/egg_counter.py count IMG    # count one image with the saved model
"""
import json
import os
import sys

import cv2
import numpy as np
import pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
IMG_DIR = os.path.join(ROOT, "data-2", "ovitrap_sample_pics")
LABELS = os.path.join(ROOT, "data-2", "observed_egg_counts.csv")
MODEL = os.path.join(ROOT, "ml", "egg_counter_model.json")

LEVELS = (10, 14, 18, 24, 32, 45)          # top-hat contrast levels
AREA = (3, 200)                    # speck area limits in pixels (at about 1536 x 2048)
TARGET_WIDTH = 1536                # images are resized to this width first
KERNEL = 11                        # top-hat structuring element size (px)


def load(path):
    img = cv2.imread(path)
    if img is None:
        raise FileNotFoundError(path)
    if img.shape[1] != TARGET_WIDTH:
        s = TARGET_WIDTH / img.shape[1]
        img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
    return img


def stick_mask(img):
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    green = cv2.inRange(hsv, (35, 40, 40), (90, 255, 255))
    m = cv2.morphologyEx(cv2.bitwise_not(green), cv2.MORPH_OPEN, np.ones((15, 15), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n < 2:
        return None
    k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    mask = (lab == k).astype(np.uint8) * 255
    return cv2.erode(mask, np.ones((31, 31), np.uint8))


def features(path):
    img = load(path)
    mask = stick_mask(img)
    if mask is None or mask.sum() == 0:
        return None
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    gray = cv2.GaussianBlur(gray, (3, 3), 0)
    th = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT,
                          cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (KERNEL, KERNEL)))
    inside = mask > 0
    area_px = float(inside.sum())
    f = {"stick_area_mpx": area_px / 1e6,
         "stick_mean": float(gray[inside].mean()),
         "stick_std": float(gray[inside].std())}
    for t in LEVELS:
        dark = ((th > t) & inside).astype(np.uint8)
        n, _, st, _ = cv2.connectedComponentsWithStats(dark)
        c, a = 0, 0
        for i in range(1, n):
            ar, w, h = st[i, 4], st[i, 2], st[i, 3]
            if AREA[0] <= ar <= AREA[1] and max(w, h) / max(1, min(w, h)) < 3.5:
                c += 1
                a += ar
        f[f"n{t}"] = c
        f[f"a{t}"] = a
    return f


def design(F):
    """Feature matrix for the regression (counts and areas on a log scale, plus stick size)."""
    cols = []
    for t in LEVELS:
        cols.append(np.log1p(F[f"n{t}"].values))
        cols.append(np.log1p(F[f"a{t}"].values))
    cols.append(F["stick_area_mpx"].values)
    cols.append(F["stick_std"].values / 50.0)
    return np.column_stack(cols)


def ridge_fit(X, y, lam=1.0):
    mu, sd = X.mean(0), X.std(0) + 1e-9
    Z = (X - mu) / sd
    A = np.column_stack([np.ones(len(Z)), Z])
    R = lam * np.eye(A.shape[1]); R[0, 0] = 0
    w = np.linalg.solve(A.T @ A + R, A.T @ y)
    return {"mu": mu.tolist(), "sd": sd.tolist(), "w": w.tolist()}


def ridge_predict(m, X):
    Z = (X - np.array(m["mu"])) / np.array(m["sd"])
    return np.column_stack([np.ones(len(Z)), Z]) @ np.array(m["w"])


def extract_all(df):
    rows = []
    for c in df["code"]:
        f = features(os.path.join(IMG_DIR, c + ".JPEG"))
        rows.append(f)
    return pd.DataFrame(rows, index=df.index)


def summarize(obs, pred, label):
    err = (pred - obs).abs()
    sp = pd.Series(pred).corr(pd.Series(obs.values), method="spearman")
    within3 = ((pred - obs).abs() <= 3).mean()
    within30 = (((pred - obs).abs() <= 0.3 * obs) | ((pred - obs).abs() <= 2)).mean()
    print(f"{label}: Spearman {sp:.2f}  MAE {err.mean():.1f}  median abs err {err.median():.1f}  "
          f"within 3 eggs {within3:.0%}  within 30% (or 2 eggs) {within30:.0%}")


def evaluate(seed=0):
    df = pd.read_csv(LABELS)
    F = extract_all(df)
    ok = F.notna().all(axis=1)
    df, F = df[ok].reset_index(drop=True), F[ok].reset_index(drop=True)
    X, y = design(F), np.log1p(df["count_obs"].values)
    rng = np.random.default_rng(seed)
    idx = rng.permutation(len(df))
    folds = np.array_split(idx, 5)
    pred = np.zeros(len(df))
    for k in range(5):
        te = folds[k]
        tr = np.concatenate([folds[j] for j in range(5) if j != k])
        m = ridge_fit(X[tr], y[tr])
        pred[te] = np.expm1(ridge_predict(m, X[te])).clip(0, None)
    df["pred"] = pred
    summarize(df["count_obs"], df["pred"], "5-fold CV, all")
    for lo, hi in [(0, 10), (10, 50), (50, 400)]:
        s = df[(df.count_obs > lo) & (df.count_obs <= hi)]
        print(f"  obs {lo+1}-{hi}: n={len(s)}  mean obs {s.count_obs.mean():.1f}  mean pred {s.pred.mean():.1f}  "
              f"MAE {(s.pred - s.count_obs).abs().mean():.1f}")
    # baseline: always predict the median
    base = pd.Series(np.full(len(df), df.count_obs.median()))
    print(f"constant median baseline: MAE {(base - df.count_obs).abs().mean():.1f}")
    df.to_csv(os.path.join(ROOT, "ml", "egg_counter_cv.csv"), index=False)


def fit():
    df = pd.read_csv(LABELS)
    F = extract_all(df)
    ok = F.notna().all(axis=1)
    df, F = df[ok], F[ok]
    X, y = design(F), np.log1p(df["count_obs"].values)
    m = ridge_fit(X, y)
    m["train_min"], m["train_max"] = X.min(0).tolist(), X.max(0).tolist()
    json.dump(m, open(MODEL, "w"))
    print("saved", MODEL, "trained on", len(df), "images")


def count(path):
    """Estimate with a wide range taken from cross-validation.

    In 5-fold CV the true count was between 0.29 and 3.8 times the estimate for 80% of images
    (observed+1 over predicted+1), so the range below is that interval. The estimate alone is not
    reliable, and it under-counts dense sticks, so estimates of 15 or more are flagged for review.
    """
    m = json.load(open(MODEL))
    f = features(path)
    if f is None:
        return {"count": None, "range": None, "needs_review": True, "note": "stick not found"}
    X = design(pd.DataFrame([f]))
    est = float(np.expm1(ridge_predict(m, X))[0].clip(0, None))
    low = max(0, int(round(0.29 * (est + 1) - 1)))
    high = int(round(3.8 * (est + 1) - 1))
    return {"count": int(round(est)), "range": [low, high], "needs_review": bool(est >= 15)}

if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "evaluate"
    if cmd == "evaluate":
        evaluate()
    elif cmd == "fit":
        fit()
    elif cmd == "count":
        print(count(sys.argv[2]))
