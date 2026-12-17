# パチ盛り！PV：撮った映像を素材にして、つなぐ のプロジェクト JSON を作る
import json, os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, 'shots')
MEDIA = os.path.join(HERE, 'media')
GAME = os.path.normpath(os.path.join(HERE, '..'))
FPS = 30
os.makedirs(MEDIA, exist_ok=True)

# ---- 素材：コマ → MP4（H.264） ----
SHOT_NAMES = ['01_title', '02_pour', '03_fill', '04_shift', '05_hand', '06_rank', '07_hand2', '08_tally']
nframes = {}
for s in SHOT_NAMES:
    d = os.path.join(SHOTS, s)
    nframes[s] = len([f for f in os.listdir(d) if f.endswith('.jpg')])
    out = os.path.join(MEDIA, f'pachimori_{s}.mp4')
    if not os.path.exists(out) or '--reencode' in sys.argv:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', os.path.join(d, '%05d.jpg'),
                        '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], check=True)
AUD = ['bgm_game', 'bgm_hand', 'bgm_title', 'se_countdown', 'se_jara', 'se_chin', 'se_phase', 'se_count', 'se_print', 'se_fanfare',
       'se_record', 'se_shutter', 'se_rankup', 'se_timeup', 'se_coin', 'se_shake']
for a in AUD:
    shutil.copy(os.path.join(GAME, 'assets/audio', a + '.mp3'), os.path.join(MEDIA, a + '.mp3'))

info = json.load(open(os.path.join(SHOTS, 'info.json')))
T = json.load(open(os.path.join(HERE, 'timing.json')))   # 映像の中の目印（コマ番号）
dur = lambda s: nframes[s] / FPS

media = {s: {'name': f'pachimori_{s}.mp4'} for s in SHOT_NAMES}
media.update({a: {'name': a + '.mp3'} for a in AUD})

clips, texts, shapes, effects, audios = [], [], [], [], []
OVERLAP = {'fade', 'slide', 'wipe', 'zoom', 'flip', 'cube'}
cur = 0.0
marks = {}


def clip(name, src, a, b, speed=1.0, tr=None, **kw):
    """src の a〜b 秒を使う。タイムライン上の開始秒を返す"""
    global cur
    c = {'media': src, 'in': round(a, 3), 'out': round(b, 3)}
    if speed != 1: c['speed'] = speed
    if tr: c['transition'] = tr
    c.update(kw)
    ov = tr['duration'] if tr and tr['type'] in OVERLAP else 0
    start = cur - ov
    clips.append(c)
    cur = start + (b - a) / speed
    marks[name] = (start, a, speed)
    return start


def at(name, src_t):
    """素材の中の時刻 → タイムラインの時刻"""
    start, a, speed = marks[name]
    return round(start + (src_t - a) / speed, 3)


def text(t, s, e, **kw):
    d = {'text': t, 'start': round(s, 3), 'end': round(e, 3)}
    d.update(kw)
    texts.append(d)


def sfx(media_id, t, vol=0.6, **kw):
    d = {'media': media_id, 'start': round(max(0, t), 3), 'volume': vol, 'fadeOut': 0}
    d.update(kw)
    audios.append(d)


def gen(preset, t, vol=0.6, **kw):
    s = {'preset': preset}
    s.update(kw)
    audios.append({'sfx': s, 'start': round(max(0, t), 3), 'volume': vol})


RED = 'rgba(224,18,58,0.94)'
def step_label(num, title, s, e, y):
    # 「STEP」の赤い札＋見出し（ゲームの赤いリボンに合わせる）
    text(f'STEP {num}', s, e, font='rounded', size=0.042, color='#ffffff', stroke=None, bg=RED, y=y - 0.052, anim='slide')
    text(title, s + 0.08, e, font='rounded', size=0.072, color='#ffffff', stroke='#7a0016', strokeWidth=0.2,
         strokes=[{'color': '#ffffff', 'width': 0.34}], y=y + 0.01, anim='pop')


# ================= タイムライン =================
# 1. つかみ：山盛りの箱（ゆっくり）
s = clip('hook', '07_hand2', 0, dur('07_hand2'), speed=0.7, tr={'type': 'black', 'duration': 0.35})
e = cur
text('ドル箱に', s + 0.15, e, style='telop', font='rounded', size=0.07, y=0.705, anim='slide')
text('どこまで盛れる！？', s + 0.75, e, style='gold', font='rounded', size=0.088, y=0.785, anim='pop')
gen('dodon', s + 0.75, 0.7)

# 2. タイトル
s = clip('title', '01_title', 0.3, 2.8, tr={'type': 'white', 'duration': 0.3})
gen('kiran', s + 0.05, 0.5)
text('3D ドル箱山盛りゲーム', s + 0.5, cur, font='rounded', size=0.05, color='#ffffff', stroke=None, bg='rgba(0,0,0,0.55)', y=0.66, anim='fade')

# 3. STEP 1：出玉を受ける（カウントダウン → 注ぎ始め）
p0 = T['pour_in']
s = clip('pour', '02_pour', p0, T['pour_out'], tr={'type': 'none', 'duration': 0})
sfx('se_countdown', s, 0.7, **{'in': round(1.0 + p0, 3)})  # 素材の 0 秒 = カウントダウンの 1 秒目
step_label(1, '出玉をドル箱で受けとめる', s + 0.2, cur + 2.2, 0.33)
gen('pop', s + 0.2, 0.4)
start_pour = at('pour', T['pour_start'])
k = start_pour
while k < cur:
    sfx('se_jara', k, 0.5)
    k += 0.19

# 4. 早回し：箱がいっぱいになるまで
s = clip('fill', '03_fill', 0, dur('03_fill'), speed=T['fill_speed'])
k = s
while k < cur - 0.1:
    sfx('se_jara', k, 0.45)
    k += 0.17
text('押すと出る・スライドで箱が動く', s + 0.25, cur, font='rounded', size=0.05, style='telop', y=0.43, anim='fade')

# 5. STEP 2：手盛りタイム
s = clip('shift', '04_shift', 0, T['shift_out'], speed=T['shift_speed'], tr={'type': 'none', 'duration': 0})
sfx('se_phase', s, 0.6)
step_label(2, '後半は“手盛り”で勝負', s + 0.5, cur + 0.35, 0.80)
gen('pop', s + 0.5, 0.4)

# 6. 手で置く
s = clip('hand', '05_hand', T['hand_in'], T['hand_out'], speed=T['hand_speed'])
for f in T['hand_drops']:
    tt = at('hand', f / FPS)
    if marks['hand'][0] <= tt < cur: sfx('se_chin', tt, 0.6)
text('1〜15玉つかんで', at('hand', T['hand_in'] + 0.3), at('hand', T['spill_at']) - 0.1, font='rounded', size=0.068, style='telop', y=0.72, anim='pop')
text('そっと置く', at('hand', T['hand_in'] + 0.7), at('hand', T['spill_at']) - 0.1, style='yellow', font='rounded', size=0.085, y=0.80, anim='pop')
text('こぼすと減る…！', at('hand', T['spill_at']), cur, style='double', font='rounded', size=0.08, y=0.76, anim='pop')
gen('hyuu', at('hand', T['spill_at']) - 0.1, 0.45)

# 7. 称号アップ
s = clip('rank', '06_rank', T['rank_in'], T['rank_out'], speed=T['rank_speed'])
for f in T['rank_drops']:
    tt = at('rank', f / FPS)
    if s <= tt < cur: sfx('se_chin', tt, 0.6)
sfx('se_rankup', at('rank', T['toast_rank']), 0.6)
text('高く盛るほど', at('rank', T['toast_rank']) - 0.4, cur, font='rounded', size=0.066, style='telop', y=0.72, anim='pop')
text('称号アップ！', at('rank', T['toast_rank']) - 0.1, cur, style='pop3d', font='rounded', size=0.1, y=0.805, anim='pop')

# 8. STEP 3：計数機で精算
s = clip('tally', '08_tally', T['tally_in'], info['resultFrame'] / FPS, speed=T['tally_speed'], tr={'type': 'none', 'duration': 0})
sfx('se_shutter', at('tally', T['photo']), 0.7)
k = at('tally', T['pour_tally'][0])
while k < at('tally', T['pour_tally'][1]):
    sfx('se_jara', k, 0.55); k += 0.12
k = at('tally', T['count'][0])
while k < at('tally', T['count'][1]):
    sfx('se_count', k, 0.45); k += 0.13 / T['tally_speed'] * 1.0
sfx('se_print', at('tally', T['print']), 0.6)
step_label(3, '計数機でジャラジャラ精算', at('tally', T['tilt']) - 0.3, at('tally', T['print']), T['label_y_tally'])
gen('pop', at('tally', T['tilt']) - 0.3, 0.4)

# 9. 結果
r0 = info['resultFrame'] / FPS
s = clip('result', '08_tally', r0, r0 + T['result_len'])
for dt_ in (0.1, 0.4, 0.7, 0.95):
    sfx('se_coin', s + dt_, 0.35)
sfx('se_fanfare', at('result', r0 + 1.13), 0.75)
sfx('se_record', at('result', r0 + 2.33), 0.6)
text('記念写真も\n撮れる！', at('result', r0 + 1.6), cur, font='rounded', size=0.036, color='#ffffff', stroke=None, bg=RED, x=0.15, y=0.15, rotation=-8, anim='pop')
shapes.append({'kind': 'arrow', 'start': at('result', r0 + 1.8), 'end': cur, 'x': 0.255, 'y': 0.2, 'w': 0.075, 'h': 0.045, 'rotation': -15, 'fill': '#ffe14d', 'anim': 'pop', 'loop': 'float'})

# 10. エンドカード（タイトル画面のつづき）
s = clip('end', '01_title', dur('01_title') - T['end_len'], dur('01_title'), tr={'type': 'fade', 'duration': 0.5})
e = cur
text('スマホ・PCのブラウザで', s + 0.3, e, font='rounded', size=0.055, style='telop', y=0.63, anim='fade')
text('いますぐ無料で遊べる！', s + 0.55, e, style='yellow', font='rounded', size=0.075, y=0.70, anim='pop')
text(T['url'], s + 0.9, e, style='label', font='rounded', size=0.046, color='#111111', stroke=None, bg='#ffe14d', y=0.80, anim='slide')
text('#パチ盛り', s + 1.1, e, font='rounded', size=0.05, color='#ffffff', stroke='#e0123a', strokeWidth=0.25, y=0.87, anim='fade')
gen('kettei', s + 0.55, 0.45)

# BGM
audios.insert(0, {'media': 'bgm_game', 'start': 0, 'in': 0, 'out': marks['shift'][0], 'volume': 0.42, 'fadeIn': 0.3, 'fadeOut': 0.5})
audios.insert(1, {'media': 'bgm_hand', 'start': round(marks['shift'][0] + 1.4, 3), 'in': 0, 'out': round(marks['tally'][0] - marks['shift'][0] - 1.4, 3), 'volume': 0.45, 'fadeIn': 0.4, 'fadeOut': 0.4})
audios.append({'media': 'bgm_title', 'start': round(marks['end'][0], 3), 'in': 0, 'volume': 0.45, 'fadeIn': 0.6, 'fadeOut': 1.2})

proj = {
    'version': 1, 'name': 'パチ盛り！ PV', 'width': 1080, 'height': 1920, 'fps': FPS,
    'background': '#000000', 'fadeOut': 0.8,
    'media': media, 'clips': clips, 'texts': texts, 'shapes': shapes, 'effects': effects, 'audios': audios,
}
json.dump(proj, open(os.path.join(HERE, 'project.json'), 'w'), ensure_ascii=False, indent=1)
print('length', round(cur, 2), 's')
for k2, v in marks.items(): print(k2, round(v[0], 2))
