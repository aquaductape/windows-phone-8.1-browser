"""Reproduce Calendar geometry measurements from the original lossless capture.

Usage: python tools/analyze-calendar-reference.py <recording-directory>
Requires numpy and OpenCV with FFmpeg BGRA decoding when PNG exports are incomplete.
"""
import argparse
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("recording", type=Path)
parser.add_argument("--output", type=Path, default=Path("reference-assets/navigation-calendar-audit"))
args = parser.parse_args()
index = [json.loads(line) for line in (args.recording / "frame-index.jsonl").read_text().splitlines()]
scenario = json.loads((args.recording / "scenario.json").read_text())
manifest = json.loads((args.recording / "manifest.json").read_text())
if manifest["recordingId"] != "da739b92dd4a4c32a5be912b23740f7d" or scenario["recordingId"] != manifest["recordingId"]:
    raise ValueError("The Calendar frame and contact numbers belong to recording da739b92dd4a4c32a5be912b23740f7d")
if any(row["frameIndex"] != n for n, row in enumerate(index)):
    raise ValueError("Expected a contiguous, ordered frame index starting at zero")


def verified_gray(image, number):
    if image is None or image.shape != (800, 480, 4) or image.dtype != np.uint8:
        raise ValueError(f"Expected native 480×800 BGRA pixels for frame {number}")
    if hashlib.sha256(image.tobytes()).hexdigest() != index[number]["pixelSha256"]:
        raise ValueError(f"Source pixel hash mismatch at frame {number}")
    return cv2.cvtColor(image, cv2.COLOR_BGRA2GRAY)


def load_samples(numbers):
    samples = {}
    for n in numbers:
        exported = args.recording / "frames" / f"{n:08d}.png"
        if exported.is_file():
            samples[n] = verified_gray(cv2.imread(str(exported), cv2.IMREAD_UNCHANGED), n)
    missing = numbers - samples.keys()
    if missing:
        # The MKV has variable PTS. Advance from frame zero in presentation order.
        video = cv2.VideoCapture(str(args.recording / "capture.mkv"), cv2.CAP_FFMPEG)
        try:
            if not video.isOpened() or not video.set(cv2.CAP_PROP_CONVERT_RGB, 0):
                raise RuntimeError("Cannot open the FFV1 capture with original BGRA channels")
            for n in range(max(missing) + 1):
                if not video.grab():
                    raise RuntimeError(f"Capture ended before source frame {n}")
                if n in missing:
                    ok, image = video.retrieve()
                    if not ok:
                        raise RuntimeError(f"Cannot decode source frame {n}")
                    samples[n] = verified_gray(image, n)
        finally:
            video.release()
    return samples


expansion_numbers = range(3430, 3501, 2)
plane_numbers = range(3155, 3246, 5)
frames = load_samples({3064, 3262, *expansion_numbers, *plane_numbers})


# Every pixel in this unchanged last-row template belongs to the original
# source. A DOM pose or browser screenshot is never used to fit the motion.
template = frames[3262][475:542]
expansion = []
release = scenario["steps"][12]["input"]["endVideoTimeMs"]
for number in expansion_numbers:
    search = frames[number][450:728]
    _, correlation, _, location = cv2.minMaxLoc(cv2.matchTemplate(search, template, cv2.TM_CCOEFF_NORMED))
    top = location[1] + 450
    expansion.append({"frame": number, "ms": round(index[number]["videoTimeMs"] - release, 4),
                      "followingRow4top": top, "progress": round((top - 475) / 185, 6), "score": correlation})

# SIFT supplies independent source-plane checks. Repeated calendar dates can
# produce false fits: consumers must retain only the documented >=80-inlier
# Month fits. Low-confidence results remain in the evidence rather than being
# relabelled as valid measurements.
sift = cv2.SIFT_create(4000)
matcher = cv2.BFMatcher()
references = {}
for mode, number in [("year", 3064), ("month", 3262)]:
    image = frames[number]
    mask = np.zeros_like(image)
    mask[40:720] = 255
    references[mode] = sift.detectAndCompute(image, mask)
release = scenario["steps"][11]["input"]["endVideoTimeMs"]
planes = []
for number in plane_numbers:
    image = frames[number]
    mask = np.zeros_like(image)
    mask[40:720] = 255
    points, descriptors = sift.detectAndCompute(image, mask)
    row = {"frame": number, "ms": round(index[number]["videoTimeMs"] - release, 4), "fits": {}}
    for mode, (source_points, source_descriptors) in references.items():
        matches = [a for a, b in matcher.knnMatch(source_descriptors, descriptors, k=2) if a.distance < .65 * b.distance]
        if len(matches) < 10:
            continue
        source = np.float32([source_points[m.queryIdx].pt for m in matches])
        target = np.float32([points[m.trainIdx].pt for m in matches])
        matrix, inliers = cv2.findHomography(source, target, cv2.RANSAC, 1.5)
        if matrix is not None:
            row["fits"][mode] = {"inliers": int(inliers.sum()), "H": matrix.tolist()}
    planes.append(row)
args.output.mkdir(parents=True, exist_ok=True)
(args.output / "month-expansion-template.json").write_text(json.dumps(expansion, indent=2) + "\n")
(args.output / "year-to-month-homographies.json").write_text(json.dumps(planes, indent=2) + "\n")
