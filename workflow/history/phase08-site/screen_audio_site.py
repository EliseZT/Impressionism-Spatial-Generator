"""Limit the material library and the atlas to recordings that pass the same screen."""

import csv
import hashlib
import json

import numpy as np


VOICE_MUSIC_THRESHOLD=.15


def screened_audio(root):
    index=root/"Landscape_Audio_Dataset/nature_100_work"
    with (index/"review_voice_clean.csv").open(encoding="utf-8-sig",newline="") as stream:
        reviewed={row["id"]:row for row in csv.DictReader(stream)}
    records=json.loads((index/"voice_screening.json").read_text(encoding="utf-8-sig"))["results"]
    accepted=set()
    withheld={}
    for audio_id,row in reviewed.items():
        if row["status"]:
            continue
        screen=records.get(audio_id)
        if not screen or screen.get("sha256")!=row["original_sha256"]:
            withheld[audio_id]={"reason":"Missing or stale screening result"}
            continue
        with (index/row["original_file"]).open("rb") as handle:
            if hashlib.file_digest(handle,"sha256").hexdigest()!=screen["sha256"]:
                withheld[audio_id]={"reason":"Recording bytes differ from the screened version"}
                continue
        hits=[item for item in screen["top"] if item["kind"] in ("speech","music")
              and item["confidence"]>=VOICE_MUSIC_THRESHOLD]
        if screen["flags"] or screen["speech_spans"] or hits:
            withheld[audio_id]={"reason":"Possible speech or music","hits":hits}
        else:
            accepted.add(audio_id)
    return accepted,withheld


class CleanRecommendations:
    def __init__(self,phase,eligible):
        self.eligible=eligible
        record=json.loads((phase/"librosa_features.json").read_text(encoding="utf-8"))["recordings"]
        self.recordings={row["audio_id"]:row for row in record}
        with np.load(phase/"imagebind_similarity.npz",allow_pickle=False) as data:
            self.fragments={identity:i for i,identity in enumerate(data["fragment_ids"].tolist())}
            self.clips={identity:i for i,identity in enumerate(data["segment_ids"].tolist())}
            self.recording_scores=data["recording_cosine"]
            self.clip_scores=data["segment_cosine"]
            self.audio=data["audio_ids"].tolist()

    def rank(self,fragment,allowed):
        i=self.fragments[fragment]
        candidates=[j for j,audio_id in enumerate(self.audio) if audio_id in self.eligible
                    and self.recordings[audio_id]["category"] in allowed]
        ranked=sorted(candidates,key=lambda j:(-float(self.recording_scores[i,j]),self.audio[j]))[:5]
        hits=[]
        for j in ranked:
            recording=self.recordings[self.audio[j]]
            clip=max(recording["segments"],key=lambda row:float(self.clip_scores[i,self.clips[row["segment_id"]]]))
            hits.append(dict(id=self.audio[j],category=recording["category"],score=float(self.recording_scores[i,j]),
                             start=clip["start_seconds"],stop=clip["stop_seconds"],
                             clip=f'media/segments/{clip["segment_id"]}.ogg'))
        return hits
