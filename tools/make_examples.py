"""예시 그림 세 장(가상 인물, 반팔 티, 긴바지)을 코드로 그림. 실제 사람이나 상품 사진을 쓰지 않음.
실행: python tools/make_examples.py  (numpy, opencv-python 필요)"""
import os
import cv2
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "examples")
K = 2   # 두 배로 그린 뒤 줄여 가장자리를 매끈하게


def curve(pts, n=16):
    """점들을 지나는 매끈한 닫힌 곡선 (Catmull-Rom). (x, y, 1)은 각진 모서리"""
    P = [np.array(p[:2], float) for p in pts]; hard = [len(p) > 2 for p in pts]; out = []
    for i in range(len(P)):
        a, b, c, d = P[i-1], P[i], P[(i+1) % len(P)], P[(i+2) % len(P)]
        if hard[i]: a = b
        if hard[(i+1) % len(P)]: d = c
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(.5*((2*b) + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (3*b-a-3*c+d)*t**3))
    return np.array(out)


def mask(size, pts):
    m = np.zeros((size[1]*K, size[0]*K), np.uint8); cv2.fillPoly(m, [np.int32(curve(pts)*K)], 255, cv2.LINE_AA); return m


def paint(im, m, color, depth, soft, seed=None, fold=0):
    """색을 칠하고 가장자리를 어둡게 해 둥글어 보이게 함. fold는 옷 주름의 세기"""
    a = m.astype(np.float32)/255; inner = cv2.GaussianBlur(a, (0, 0), soft*K)
    tone = 1 - depth*(1 - np.clip((inner - .5)*2, 0, 1))
    if seed is not None:
        n = cv2.GaussianBlur(np.random.default_rng(seed).normal(0, 1, m.shape).astype(np.float32), (0, 0), sigmaX=11*K, sigmaY=48*K); tone += fold*n/np.abs(n).max()
    c = np.array(color[::-1], np.float32)*tone[..., None]
    im[:] = im*(1 - a[..., None]) + c*a[..., None]


def line(im, m, pts, dark, w=2):
    l = np.zeros(m.shape, np.uint8); cv2.polylines(l, [np.int32(np.array(pts, float)*K)], False, 255, w*K//2, cv2.LINE_AA)
    a = cv2.GaussianBlur(l, (0, 0), .7*K).astype(np.float32)/255*(m/255.)*dark; im *= (1 - a[..., None])


def save(im, size, name, out=None):
    im = np.clip(cv2.resize(im, out or size, interpolation=cv2.INTER_AREA), 0, 255).astype(np.uint8)
    cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tofile(os.path.join(OUT, name))


def mirror(half, cx):
    return [(cx + p[0], *p[1:]) for p in half] + [(cx - p[0], *p[1:]) for p in half[::-1]]


def person():
    S = W, H = 720, 1280; cx = 360
    y = np.linspace(0, 1, H*K, dtype=np.float32)[:, None, None]
    im = np.ones((H*K, W*K, 3), np.float32)*(np.array([226, 232, 236], np.float32)*(1.02 - .06*y))
    im[1118*K:] = np.array([196, 206, 214], np.float32)
    im = cv2.GaussianBlur(im, (0, 0), 5*K)
    sh = np.zeros((H*K, W*K), np.uint8); cv2.ellipse(sh, (cx*K, 1192*K), (150*K, 15*K), 0, 0, 360, 255, -1)
    im *= 1 - .28*(cv2.GaussianBlur(sh, (0, 0), 9*K).astype(np.float32)/255)[..., None]
    skin = (214, 176, 150)
    for s in (-1, 1):   # 팔과 다리
        arm = mask(S, [(cx+s*x, yy) for x, yy in [(78, 268), (104, 276), (117, 310), (127, 400), (140, 480), (152, 570), (158, 612), (163, 650), (156, 684), (143, 688), (137, 655), (135, 612), (121, 560), (104, 480), (90, 400), (80, 330)]])
        paint(im, arm, skin, .2, 11)
        leg = mask(S, [(cx+s*x, yy) for x, yy in [(6, 700), (4, 760), (12, 860), (17, 930), (16, 1010), (22, 1110), (20, 1160), (18, 1188), (34, 1199), (62, 1197), (68, 1184), (54, 1158), (54, 1110), (70, 1010), (66, 930), (80, 840), (90, 730), (88, 660)]])
        paint(im, leg, skin, .2, 13)
    torso = mask(S, mirror([(0, 236), (28, 246), (62, 258), (96, 270), (106, 300), (92, 350), (80, 420), (74, 490), (78, 550), (90, 620), (92, 690), (40, 720), (0, 724)], cx)); paint(im, torso, skin, .16, 17)
    neck = mask(S, mirror([(27, 180), (28, 225), (40, 252), (0, 262)], cx)); paint(im, neck, (200, 160, 134), .12, 9)
    tank = mask(S, mirror([(26, 262, 1), (52, 258, 1), (60, 320), (90, 366), (81, 430), (76, 490), (80, 560), (86, 610, 1), (0, 612)], cx)
                [:8] + [(cx-86, 610, 1), (cx-80, 560), (cx-76, 490), (cx-81, 430), (cx-90, 366), (cx-60, 320), (cx-52, 258, 1), (cx-26, 262, 1), (cx, 322)])
    paint(im, tank, (232, 233, 235), .16, 14, 3, .05)
    shorts = mask(S, mirror([(82, 592, 1), (92, 660), (97, 790, 1), (8, 796, 1), (0, 734, 1)], cx)); paint(im, shorts, (84, 96, 114), .22, 14, 5, .12)
    line(im, shorts, [(cx-86, 612), (cx+86, 612)], .3); line(im, shorts, [(cx, 612), (cx, 734)], .25)
    head = mask(S, mirror([(0, 74), (36, 84), (51, 122), (48, 162), (31, 198), (0, 212)], cx)); paint(im, head, skin, .15, 12)
    hair = mask(S, [(cx-52, 142), (cx-55, 104), (cx-36, 72), (cx, 62), (cx+36, 72), (cx+55, 104), (cx+52, 142), (cx+45, 118), (cx+20, 106), (cx-18, 108), (cx-44, 118)]); paint(im, hair, (62, 52, 47), .25, 8, 9, .1)
    save(im, S, "person.jpg")


def tee():
    S = W, H = 900, 1000; cx = 450; im = np.full((H*K, W*K, 3), 255, np.float32)
    half = [(112, 62, 1), (212, 102), (262, 160), (328, 356, 1), (252, 384, 1), (238, 290, 1), (239, 600), (244, 930, 1)]
    m = mask(S, mirror(half, cx)); cv2.ellipse(m, (cx*K, 62*K), (112*K, 78*K), 0, 0, 360, 0, -1, cv2.LINE_AA)
    paint(im, m, (126, 150, 134), .2, 15, 1, .1)
    t = np.radians(np.linspace(10, 170, 60)); line(im, m, np.c_[cx+136*np.cos(t), 62+102*np.sin(t)], .3)
    line(im, m, [(cx-245, 908), (cx+245, 908)], .28)
    for s in (-1, 1): line(im, m, [(cx+s*322, 338), (cx+s*250, 365)], .28); line(im, m, [(cx+s*212, 102), (cx+s*222, 200), (cx+s*238, 290)], .3)
    save(im, S, "tee.jpg", (1440, 1600))   # 크게 남겨야 입힐 때 가장자리가 매끈함


def pants():
    S = W, H = 700, 1000; cx = 350; im = np.full((H*K, W*K, 3), 255, np.float32)
    m = mask(S, mirror([(118, 50, 1), (150, 180), (168, 300), (164, 620), (152, 955, 1), (46, 955, 1), (30, 620), (0, 312, 1)], cx))
    paint(im, m, (66, 76, 98), .24, 14, 2, .14)
    line(im, m, [(cx-128, 88), (cx+128, 88)], .35); line(im, m, [(cx, 88), (cx, 312)], .35); line(im, m, [(cx, 88), (cx+26, 92), (cx+27, 200), (cx, 236)], .22)
    for s in (-1, 1): line(im, m, [(cx+s*66, 88), (cx+s*146, 176)], .3); line(im, m, [(cx+s*88, 330), (cx+s*98, 945)], .18); line(im, m, [(cx+s*46, 936), (cx+s*154, 936)], .25)
    save(im, S, "pants.jpg")


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); person(); tee(); pants()
