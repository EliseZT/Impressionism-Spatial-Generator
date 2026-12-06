import cv2
import numpy as np
from PIL import Image

def extract_shape(path):
    with Image.open(path) as handle:
        image=handle.convert("RGB")
    image.thumbnail((420,420),Image.Resampling.LANCZOS)
    a=np.asarray(image)
    gray=cv2.cvtColor(a,cv2.COLOR_RGB2GRAY)
    edge=cv2.Canny(cv2.GaussianBlur(gray,(5,5),1.25),37,90)
    height,width=edge.shape
    edge[:4]=0
    edge[-4:]=0
    edge[:,:4]=0
    edge[:,-4:]=0
    contours,_=cv2.findContours(edge,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    usable=[path for path in contours if cv2.arcLength(path,False)>=max(width,height)*.045]
    longest=sorted(usable,key=lambda path:cv2.arcLength(path,False),reverse=True)[:28]
    paths=[]
    for path in longest:
        compact=cv2.approxPolyDP(path,1.3,False).reshape(-1,2)
        if len(compact)>=2:
            paths.append([(round(x/width,4),round(y/height,4)) for x,y in compact])
    ys,xs=np.nonzero(edge)
    center=(float(xs.mean()/width),float(ys.mean()/height)) if len(xs) else (.5,.5)
    regions=np.array_split(edge,3,axis=0)
    gradient=[float(section.mean()/255) for section in regions]
    return dict(paths=paths,edgeCentroid=center,fragmentation=min(1,len(usable)/80),
                gradient=gradient,aspect=width/height,contours=len(usable))


