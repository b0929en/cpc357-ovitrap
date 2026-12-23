"""Quick feasibility check: classical blob counter vs observed counts (Zenodo data-2).

Not the final egg counter. It only shows whether a simple OpenCV method tracks the
technician's counts, to help choose a dataset.
"""
import os
import sys
import cv2
import numpy as np
import pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
IMG_DIR = os.path.join(ROOT, "data-2", "ovitrap_sample_pics")
LABELS = os.path.join(ROOT, "data-2", "observed_egg_counts.csv")

DIFF_T = 28            # how much darker than local background a pixel must be
MIN_A, MAX_A = 6, 400  # blob area limits in pixels at 1536x2048
SCALE = 1.0


def count_eggs(path):
    img = cv2.imread(path)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    green = cv2.inRange(hsv, (35, 40, 40), (90, 255, 255))     # background wall
    stick = cv2.bitwise_not(green)
    stick = cv2.morphologyEx(stick, cv2.MORPH_OPEN, np.ones((15, 15), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(stick)
    if n < 2:
        return 0
    k = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    mask = (lab == k).astype(np.uint8) * 255
    mask = cv2.erode(mask, np.ones((25, 25), np.uint8))        # drop edges and shadows
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    bg = cv2.medianBlur(gray, 51)
    diff = cv2.subtract(bg, gray)
    dark = ((diff > DIFF_T) & (mask > 0)).astype(np.uint8) * 255
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    n, _, stats, _ = cv2.connectedComponentsWithStats(dark)
    count = 0
    for i in range(1, n):
        a = stats[i, cv2.CC_STAT_AREA]
        w, h = stats[i, cv2.CC_STAT_WIDTH], stats[i, cv2.CC_STAT_HEIGHT]
        if MIN_A <= a <= MAX_A and max(w, h) / max(1, min(w, h)) < 4:
            count += 1
    return count


if __name__ == "__main__":
    df = pd.read_csv(LABELS)
    if len(sys.argv) > 1:
        df = df.sample(int(sys.argv[1]), random_state=0)
    df["pred"] = [count_eggs(os.path.join(IMG_DIR, c + ".JPEG")) for c in df["code"]]
    err = (df["pred"] - df["count_obs"]).abs()
    print("images", len(df))
    print("Spearman", round(df["pred"].corr(df["count_obs"], method="spearman"), 3))
    print("Pearson ", round(df["pred"].corr(df["count_obs"]), 3))
    print("MAE", round(err.mean(), 1), " median abs err", round(err.median(), 1))
    for lo, hi in [(0, 10), (10, 50), (50, 400)]:
        s = df[(df.count_obs > lo) & (df.count_obs <= hi)]
        if len(s):
            print(f"obs {lo+1}-{hi}: n={len(s)} MAE={(s.pred - s.count_obs).abs().mean():.1f} "
                  f"mean obs={s.count_obs.mean():.1f} mean pred={s.pred.mean():.1f}")
    df.to_csv(os.path.join(ROOT, "ml", "baseline_zenodo_results.csv"), index=False)
