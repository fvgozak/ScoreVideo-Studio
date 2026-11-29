#!/usr/bin/env python3
"""Local-only MP4 container/stream verification, optionally compare to a fresh export report."""
import argparse, json, math, shutil, subprocess, sys
from pathlib import Path
from fractions import Fraction
p=argparse.ArgumentParser();p.add_argument('mp4',type=Path);p.add_argument('--report',type=Path);p.add_argument('--frames-dir',type=Path,help='Optional: decode three inspection PNGs');a=p.parse_args()
if not a.mp4.is_file():sys.exit('MP4 file not found')
if not shutil.which('ffprobe'):sys.exit('ffprobe is required for this optional check')
raw=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,avg_frame_rate,nb_frames,duration,start_time:format=duration,size','-of','json',str(a.mp4.resolve())],text=True))
def number(x):
 try:
  y=float(x);return y if math.isfinite(y) else None
 except (ValueError,TypeError):return None
v=next((s for s in raw['streams'] if s.get('codec_type')=='video'),{});audio=next((s for s in raw['streams'] if s.get('codec_type')=='audio'),{});duration=number(v.get('duration')) or number(raw.get('format',{}).get('duration'))
try: fps=float(Fraction(v.get('avg_frame_rate','0/1')))
except (ValueError,ZeroDivisionError):fps=None
frames=number(v.get('nb_frames'));checks={'h264':v.get('codec_name')=='h264','aac':audio.get('codec_name')=='aac','positive_duration':bool(duration and duration>0),'positive_file_size':a.mp4.stat().st_size>4096}
warnings=[]
if a.report:
 data=json.loads(a.report.read_text()); exports=data.get('exports',[]); m=exports[-1].get('metrics') if exports else None
 if not m or exports[-1].get('status')!='encoder-completed':sys.exit('Last export report has no completed encoder metrics')
 checks.update(dimensions_match=[v.get('width'),v.get('height')]==[m.get('width'),m.get('height')], fps_match=abs(fps-m['fps'])<.02 if fps and m.get('fps') else None,frame_count_match=frames==m['frames'] if frames is not None and m.get('frames') is not None else None,bytes_match=a.mp4.stat().st_size==m.get('bytes') if m.get('bytes') else None)
 expected=m['frames']/m['fps'] if m.get('frames') and m.get('fps') else None
 checks['video_duration_match']=abs(duration-expected)<=max(.1,2/m['fps']) if duration and expected else None
 if checks.get('bytes_match') is False:warnings.append('File size differs from reported output; check that this is the same export.')
if not audio:warnings.append('No audio stream detected.')
if duration and number(audio.get('duration')) is not None:
 delta=abs(duration-number(audio['duration']));warnings.extend([f'Audio/video duration differs by {delta:.3f}s; inspect synchronization.'] if delta>.15 else [])
if a.frames_dir:
 if not shutil.which('ffmpeg'):sys.exit('ffmpeg is required for frame extraction')
 if not duration or not v:sys.exit('No decodable video duration')
 a.frames_dir.mkdir(parents=True,exist_ok=True)
 for i,t in enumerate([duration*.1,duration*.5,duration*.9],1):
  out=a.frames_dir/f'frame-{i}-{t:.3f}s.png'
  subprocess.run(['ffmpeg','-nostdin','-v','error','-n','-ss',str(t),'-i',str(a.mp4.resolve()),'-frames:v','1',str(out)],check=True)
print(json.dumps({'schema':'scoremotion-mp4-verification/1','video':v,'audio':audio,'duration':duration,'fps':fps,'bytes':a.mp4.stat().st_size,'checks':checks,'warnings':warnings,'result':'FAIL' if False in checks.values() else 'PASS available checks (not visual/sync verification)'},indent=2))
sys.exit(1 if False in checks.values() else 0)
