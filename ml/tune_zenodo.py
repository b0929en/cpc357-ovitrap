"""Small grid over the blob counter's thresholds on a 90-image subset of Zenodo data-2."""
import os
import cv2
import numpy as np
import pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
IMG_DIR = os.path.join(ROOT, "data-2", "ovitrap_sample_pics")
df = pd.read_csv(os.path.join(ROOT, "data-2", "observed_egg_counts.csv")).sample(90, random_state=1)


def prep(path):
    img = cv2.imread(path)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    green = cv2.inRange(hsv, (35, 40, 40), (90, 255, 255))
    stick = cv2.morphologyEx(cv2.bitwise_not(green), cv2.MORPH_OPEN, np.ones((15, 15), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(stick)
    k = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    mask = cv2.erode((lab == k).astype(np.uint8) * 255, np.ones((25, 25), np.uint8))
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    diff = cv2.subtract(cv2.medianBlur(gray, 51), gray)
    return diff, mask, int((mask > 0).sum())


cache = [prep(os.path.join(IMG_DIR, c + ".JPEG")) for c in df["code"]]
rows = []
for t in (35, 50, 65, 80):
    for amin in (8, 15, 25):
        for solid in (0.0,):
            preds = []
            for diff, mask, _ in cache:
                dark = ((diff > t) & (mask > 0)).astype(np.uint8) * 255
                n, _, st, _ = cv2.connectedComponentsWithStats(dark)
                c = 0
                for i in range(1, n):
                    a, w, h = st[i, 4], st[i, 2], st[i, 3]
                    if amin <= a <= 400 and max(w, h) / max(1, min(w, h)) < 3:
                        c += 1
                preds.append(c)
            p = pd.Series(preds, index=df.index)
            rows.append((t, amin, round(p.corr(df.count_obs, method="spearman"), 3),
                         round((p - df.count_obs).abs().mean(), 1), round(p.mean(), 1)))
res = pd.DataFrame(rows, columns=["diff_T", "min_area", "spearman", "MAE", "mean_pred"])
print("mean obs", round(df.count_obs.mean(), 1))
print(res.sort_values("spearman", ascending=False).head(8).to_string(index=False))
