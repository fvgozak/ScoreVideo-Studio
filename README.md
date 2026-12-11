# ScoreMotion Studio

내가 작곡한 음악의 영상을 더 편하게 만들려고 ScoreMotion을 시작했다. MusicXML과 MIDI를 맞춰 악보, 낙하 노트, 건반을 한 화면에 담는다. 음원과 배경 이미지는 선택해서 넣을 수 있고, 미리보기와 MP4 출력에는 같은 무대 렌더링 코드를 쓴다.

## 실행 방식

| 방식 | 프로젝트 저장 | 영상 출력 | 적합한 경우 |
| --- | --- | --- | --- |
| 로컬 앱 (FastAPI) | 컴퓨터의 `data/projects/` | 브라우저 WebCodecs 또는 Chromium·FFmpeg | 서버 렌더링과 기존 프로젝트가 필요한 경우 |
| 브라우저 전용 배포 (Cloudflare Pages) | 브라우저 IndexedDB | 브라우저 WebCodecs | 별도 API 서버 없이 사용하는 경우 |

브라우저 전용 버전에서는 서버 FFmpeg 출력을 쓸 수 없다. 프로젝트도 현재 브라우저와 사이트 주소에 묶인다. 저장소를 지우거나 주소가 바뀔 때를 대비해 원본 파일과 `.scoremotion` 파일을 따로 보관하는 편이 좋다. 두 실행 방식의 차이는 [브라우저 전용 배포 안내](docs/BROWSER_ONLY_CLOUDFLARE.md)에 적었다.

## 로컬 앱 시작

Python 3.11 이상과 FFmpeg·ffprobe가 필요하다. 첫 실행 때는 의존성과 Chromium을 내려받으므로 인터넷 연결도 필요하다.

```sh
# macOS
./run.command

# Linux
./run_linux.sh
```

Windows에서는 `run_windows.bat`을 실행한다. 준비가 끝나면 `http://127.0.0.1:8765`를 열면 된다. macOS에서 포트를 바꾸려면 `SCOREVIDEO_PORT=8767 ./run.command`처럼 실행한다. 실행 스크립트가 `.venv`, Python 패키지, Playwright Chromium을 준비한다.

## 브라우저 전용 빌드

```sh
python3 -m pip install -r requirements.txt
python3 scripts/build_pages_static.py
# 생성된 dist/를 배포하려면:
npx wrangler pages deploy dist --project-name scoremotion --branch main
```

이 빌드에는 예전 FastAPI 프록시가 들어가지 않는다. `scripts/build_cloudflare_local.py` 방식은 별도로 남겨 뒀다. 배포 절차와 제약은 [Cloudflare Pages 안내](docs/BROWSER_ONLY_CLOUDFLARE.md)에 적었다.

새 빌드에는 일괄 출력의 같은 사이트 작업 화면에 필요한 Pages 헤더가 들어간다. 기존 `dist/_headers`를 유지해 재빌드했다면 `X-Frame-Options: DENY`가 남아 있을 수 있다. 그 경우 `python3 scripts/configure_batch_cloudflare_frame_v207133.py --dry-run`으로 확인하고, 같은 명령에서 `--dry-run`을 빼서 헤더를 바꾼 뒤 배포한다.

소개·기능·가이드·저널 페이지는 `site/`에 있다. 저널 글 원본은 `journal/posts/`의 한국어·영어·일본어 Markdown이며, `scripts/build_journal.py`가 공개 페이지와 사이트맵을 만든다. 새 글 초안은 `python3 scripts/new_journal.py --slug new-entry`로 시작할 수 있다. 주소는 영문 소문자와 하이픈으로 쓴다.

## 사용 흐름

1. MIDI를 올린다. MusicXML도 넣으면 악보와 연주를 맞춘다. MIDI만 넣으면 건반 중심 영상이 된다. 브라우저 전용 모드에서는 정렬 방식(자동·V1·V2-A/B/C)을 고르거나 기존 프로젝트를 다시 분석할 수 있다. 반복 악보를 전개할 때는 음자리표·조표·박자·템포·옥타브 기호의 상태를 반복 진입 지점에 맞춰 복원한다.
2. 음원이 없으면 미리보기에서는 Salamander 피아노 샘플을 실시간으로 재생한다. MP4를 만들 때 필요한 오디오는 구간별로 생성한다. 직접 준비한 음원과 배경 이미지도 넣을 수 있다.
3. 악보·MIDI·음원은 파일 칸에 드롭해 넣을 수 있다. 저장한 `.scoremotion` 프로젝트를 다시 열거나, 프로젝트 파일을 교체한 뒤 문제가 있으면 바로 되돌릴 수 있다. 직접 녹음한 연주 음원이 있다면 자동 동기화 결과를 확인하고 파형 위에서 기준점을 고친다.
4. 악보 배치, 건반·낙하 노트, 빛 효과, 카메라와 싱크를 조정하며 미리보기를 확인한다. 악보 기호 편집에서는 연결된 글자·기호와 일부 곡선을 옮기거나 숨기고, 곡률과 정렬도 조절할 수 있다. 조판 스타일과 선 굵기·재질·발광을 고르거나 디자인 프리셋을 저장할 수 있다. 색상 참고 이미지에서 대표 색을 고르고, 멜로디 강조 베타의 분석 방식과 발광 강도도 조절할 수 있다.
5. 지원 브라우저에서는 WebCodecs로 MP4를 만든다. 시작할 때 현재 출력 설정의 인코더 지원 여부를 다시 확인한다. 상단 **일괄 렌더링**에서는 여러 `.scoremotion` 파일을 순서대로 처리하고, 브라우저 기본 다운로드나 지정한 폴더로 결과를 저장한다. 여러 파일의 자동 다운로드에는 브라우저 허용이 필요할 수 있다. 로컬 앱에서는 Chromium·FFmpeg 출력도 쓸 수 있다.

일괄 렌더링의 **빠른 최적화 렌더링**은 곡마다 시험 영상을 만들지 않는다. 이전에 검증한 설정이 현재 프로젝트·환경과 맞으면 확인 후 사용하고, 그렇지 않으면 기본 경로로 출력한다. **종합 진단 출력**은 짧은 구간으로 후보를 비교하고 결과만 저장한다. 전곡 영상은 만들지 않는다. 중단한 항목은 처음부터 다시 시작할 수 있고, 대기 중인 곡의 순서도 바꿀 수 있다. 진단 화면과 JSON 보고서에서 단계별 시간·프레임 수를 확인할 수 있다.

브라우저의 전곡 MP4 출력은 지원 환경에서 인코딩과 임시 파일 저장을 별도 Worker에서 처리한다. Worker나 프레임 전달을 지원하지 않는 환경에서는 가능한 기존 출력 경로를 사용한다.

화면은 한국어·영어·일본어를 지원한다. MusicXML의 이조 정보와 오선별 발광색도 읽는다. 복잡한 반복기호, 자동 싱크, 브라우저 지원 범위는 [알려진 제한](docs/BROWSER_ONLY_CLOUDFLARE.md#작업하면서-확인한-제약)을 확인하면 된다.

실연 음원 동기화는 원본 MIDI와 오디오를 수정하지 않고 시간 대응점을 저장한다. 자동 분석 뒤 파형 편집기에서 결과를 확인하고 적용하는 방식이다. Petaluma 스타일에 쓰는 글꼴 윤곽 데이터와 수정된 OSMD는 저장소에 함께 넣었다. 사용한 글꼴과 라이브러리의 고지는 각각 `static/PETALUMA-OFL.txt`, `static/vendor/opensheetmusicdisplay.min.js.LICENSE.txt`에 있다.

악보 간격은 원본·조밀·여유 중에서 고른다. 조밀 모드에서는 한 줄에 더 많은 마디가 들어갈 수 있고, 여유 모드에서는 오선 간격도 넓어진다. 실제 결과는 악보 내용과 페이지 폭에 따라 달라진다. 조판에는 저장소에 포함한 OSMD 2.3.1을 사용한다. 템포 표시용 음악 기호의 윤곽 데이터는 Bravura Text·Petaluma Text에서 가져왔으며 라이선스 고지는 `static/music-glyph-bravura-OFL.txt`, `static/music-glyph-petaluma-OFL.txt`에 있다.

싱글라인 영상에는 Cinematic Balanced·Continuous Flow 간격도 고를 수 있다. 이 설정은 MIDI와 악보의 시간 대응을 보고 일부 마디 폭을 넓힌다. 반복 구조나 시간 정보가 불확실하면 기본 조판으로 돌아간다. 카메라의 Smooth Flow는 이동을 부드럽게 하고, Continuous View는 이동 중 선택한 음표 포인트에 줌을 준다. 프레이즈 분석은 후보만 보여주며, **연출 포인트 적용**을 눌러야 프로젝트의 카메라 포인트에 추가된다. 기존 포인트는 유지한다.

카메라 설정에서는 기본 이동 방식과 음표 포인트 사용 여부를 따로 고를 수 있다. Continuous View의 포인트 충격 효과와 Smooth Flow의 자동 충격 효과는 선택해서 켠다. 멜로디 따라가기는 자동 분석·특정 성부·선율 이어받기 중에서 대상을 고르며, 악보의 세로 위치만 조금 옮긴다. 악보에 트릴이 적혀 있고 MIDI에 대응하는 교대 타건이 확인되면 발광을 실제 타건에 맞춘다. **화면 구도 분석**은 16:9·1:1·9:16 배치를 제안할 뿐이며, 적용 후에는 되돌릴 수 있다.

## 저장소 구성

| 경로 | 내용 |
| --- | --- |
| `app.py`, `render_video.py` | 로컬 API와 서버 영상 출력 |
| `static/` | 공통 미리보기·영상 무대, 효과, 언어팩, 브라우저 저장소 |
| `site/`, `journal/`, `seo/` | 공개 페이지, 저널 원본·템플릿, 검색·공유 자료 |
| `scripts/build_pages_static.py` | API 없는 Cloudflare Pages 정적 배포본 생성 |
| `examples/` | 예제 목록과 MusicXML·MIDI 파일 |
| `tests/` | Python·JavaScript 회귀 및 렌더링 검증 |
| `docs/` | 배포 안내, 설계 기록, 이전 버전 기록 |

## 개발 점검

```sh
.venv/bin/python -m pytest -q tests/test_browser_local_store.py
node tests/test_realtime_salamander.mjs
node tests/test_parallel_audio_pipeline.mjs
.venv/bin/python tests/test_musicxml_repeat_state_browser_v11.py
node tests/test_performance_sync_v1.cjs
node tests/test_engraving_font_v11.cjs
.venv/bin/python tests/test_layout_director_browser_v14.py
node tests/test_layout_director_v14.cjs . --installed
.venv/bin/python tests/test_spatial_layout_browser_v204.py
node tests/test_trill_light.cjs
node tests/test_adaptive_composition_v206.cjs
.venv/bin/python tests/validate_local_mp4_audio_browser.py
.venv/bin/python tests/validate_mp4_worker_browser.py
```

브라우저 검사는 Playwright Chromium으로 돌린다. 전체 회귀 검사와 MP4 픽셀 확인 범위는 [QA 문서](docs/qa/README.md)와 [렌더 엔진 점검](docs/RENDER_ENGINE_AUDIT_v20.md)에 남겼다.

새 정렬·멜로디 기능에서 확인한 내용은 [변경 기록](CHANGELOG.md)에 적었다.

## 문서

- [날짜별 변경 기록](CHANGELOG.md)
- [멜로디 강조 연구 참고 자료와 구현 범위](docs/MELODY_RESEARCH_REFERENCES.md)
- [문서 전체 안내·과거 패치 기록](docs/INDEX.md)
- [브라우저 전용 Cloudflare Pages](docs/BROWSER_ONLY_CLOUDFLARE.md)

Salamander 피아노 샘플의 저작권 고지는 `static/audio/salamander/NOTICE.txt`에, 번들 라이브러리 고지는 각 LICENSE 파일에 있다.
