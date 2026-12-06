from pathlib import Path
import os
import subprocess
import sys

root=Path(__file__).resolve().parent
dependencies=root/".studio-runtime"
env=os.environ.copy()
if dependencies.is_dir():
    env["PYTHONPATH"]=str(dependencies)+os.pathsep+env.get("PYTHONPATH","")
probe=[sys.executable,"-c","import PIL, cv2, numpy"]
if subprocess.call(probe,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL):
    print("Installing Studio image-processing libraries for this copy.",flush=True)
    subprocess.check_call([sys.executable,"-m","pip","install","--upgrade","--target",str(dependencies),
                           "-r",str(root/"requirements.txt")])
    env["PYTHONPATH"]=str(dependencies)+os.pathsep+env.get("PYTHONPATH","")
arguments=sys.argv[1:]
configured=root/"Dataset Root.txt"
if "--sources" not in arguments and configured.is_file():
    arguments=["--sources",configured.read_text(encoding="utf-8-sig").strip(),*arguments]
raise SystemExit(subprocess.call([sys.executable,str(root/"serve-local.py"),*arguments],env=env))
