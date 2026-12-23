#!/bin/sh
# Contact sheet of all three fighters: sh scripts/browser/sheet.sh <outdir>
node scripts/browser/models.mjs "$1" --portraits && ffmpeg -loglevel error -y -i "$1/m0-body.png" -i "$1/m1-body.png" -i "$1/m2-body.png" -i "$1/m0-face.png" -i "$1/m1-face.png" -i "$1/m2-face.png" -filter_complex "[0][1][2]hstack=3[a];[3][4][5]hstack=3[b];[a][b]vstack" -frames:v 1 "$1/models.png"
