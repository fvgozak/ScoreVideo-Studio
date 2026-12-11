# 변경 기록

ScoreMotion을 만들면서 바꾼 내용을 커밋 날짜순으로 남긴다. 표의 링크를 누르면 그때 실제로 바뀐 코드를 볼 수 있다. 지금 쓰는 방법과 제약은 [README](README.md)와 [브라우저 전용 안내](docs/BROWSER_ONLY_CLOUDFLARE.md)에 적었다.

예전 README에 있던 버전별 설명은 [기능 이력](docs/FEATURE_HISTORY.md)에 남겼다. 초기 v1–v15 작업 메모는 [패치 기록](docs/PATCH_HISTORY_V1_V15.md)으로 따로 묶었다. 그 번호는 이 저장소의 릴리스 번호가 아니다.

## 이 기록을 읽는 방법

| 자료 | 무엇을 확인할 수 있나 | 읽을 때 주의할 점 |
| --- | --- | --- |
| 이 변경 기록 | `main`에 넣은 주요 커밋 | 각 날짜의 코드와 문서 변경을 커밋 링크로 확인할 수 있다. |
| [이전 기능 이력](docs/FEATURE_HISTORY.md) | 옛 README의 v0.16–v0.19 설명 | 당시 기능 설명이다. 지금 사용법은 README를 본다. |
| [초기 패치 v1–v15](docs/PATCH_HISTORY_V1_V15.md) | 초기 작업 메모와 당시 측정 | 패치 순서이며 Git 릴리스 번호가 아니다. |

브라우저 전용 버전의 프로젝트는 그 기기·사이트의 IndexedDB에 저장된다. `.scoremotion` 파일로 내보내거나 다시 열 수 있고, `project.json`의 `schema_version`은 1이다. 로컬 서버 버전과의 차이는 [README](README.md)에 적었다. 아래 측정값은 해당 곡과 환경에서 확인한 결과다.

## 2026-12-11 — MP4 Worker와 렌더링 경로 정리

브라우저 MP4 출력에서 인코딩과 임시 파일 쓰기를 별도 Worker로 옮길 수 있는 경로를 추가했다. 악보·건반 합성에서도 프레임마다 반복하던 계산과 할당을 줄였다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/8581fd1).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 브라우저 MP4 | 지원 환경의 전곡 출력에서 H.264 인코딩, AAC 음원 처리, MP4 묶기와 OPFS 쓰기를 Worker로 실행한다. 프레임 전달을 드라이버가 거부하면 인코딩만 메인 스레드에 두는 경로를 시도하고, Worker를 쓸 수 없으면 기존 출력 경로로 돌아간다. 시작 실패 시 임시 파일을 정리한다. | [Worker](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/offline/mp4-encode-worker.js), [연결·정리](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/offline/mp4-worker-client.js), [출력 선택](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/offline/offline.js) |
| 렌더링 계산 | 건반 빛·노트·입자용 배열을 재사용하고 WebGL 설정 조회를 줄였다. 긴 악보 SVG의 절단 템플릿을 재사용하고 필요한 구간의 디코딩을 병렬로 준비한다. 카메라 확대 중 출력 좌표와 악보 음표 빛의 캐시 경로도 손봤다. | [건반 렌더러](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/dynamic-fx/renderer.js), [악보 합성](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/gpu-composer.js), [악보 발광](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/score-core.js) |
| 일괄 작업·정적 파일 | 일괄 출력 중 편집 화면의 유휴 GPU 자원을 해제하고 끝난 뒤 다시 준비한다. Pages의 번들 라이브러리와 오디오 정적 파일에는 별도 캐시 시간을 지정했다. | [작업 화면](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/static/app.js), [Pages 헤더](https://github.com/fvgozak/ScoreVideo-Studio/blob/8581fd1/deployment/cloudflare/_headers) |

확인한 것: 기존 악보·GPU 합성·출력·프로젝트 상태 회귀 검사와 세 언어 키, 정적 빌드가 통과했다. Chromium에서 30프레임 H.264와 AAC 음원을 Worker로 묶은 MP4를 OPFS에 저장했고, Worker 시작 실패 뒤 임시 파일 제거도 확인했다. 실제 OSMD 악보의 SVG 픽셀 비교도 통과했다. 여러 분 길이의 실제 곡 출력과 Windows GPU 성능은 이번에 측정하지 않았다.

## 2026-12-08 — 일괄 출력 저장과 작업 순서

일괄 출력에서 폴더를 고르지 않아도 브라우저 다운로드로 결과를 받을 수 있게 했다. 중단한 작업은 다시 대기 상태로 돌리고 순서를 바꿀 수 있다. 빠른 출력은 곡마다 진단용 영상을 만들지 않도록 조정했다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/85d0e98).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 결과 저장 | 출력 폴더를 선택 사항으로 바꾸고, 폴더가 없으면 브라우저 다운로드를 요청한다. 자동 다운로드가 막힌 경우 작업 목록의 링크로 다시 받을 수 있다. 임시 출력 파일을 정리하기 전에 다운로드용 데이터를 준비한다. | [다운로드 처리](https://github.com/fvgozak/ScoreVideo-Studio/blob/85d0e98/static/batch-render-v20713.js), [화면 안내](https://github.com/fvgozak/ScoreVideo-Studio/blob/85d0e98/static/index.html) |
| 빠른 출력 | 평소 일괄 출력은 매번 5초·10초 후보 영상을 만들지 않는다. 같은 프로젝트와 환경에서 검증된 설정이 있으면 확인 후 사용하고, 맞는 근거가 없으면 기본 경로로 전체 영상을 만든다. 새로운 후보 비교는 **종합 진단 출력**에서 실행한다. | [설정 선택](https://github.com/fvgozak/ScoreVideo-Studio/blob/85d0e98/static/batch-render-v20713.js), [출력 중 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/85d0e98/static/offline/instant-adaptive-v207174.mjs) |
| 작업 대기열 | 대기 중인 곡의 순서를 버튼이나 드래그로 바꾸고, 실패한 항목을 개별 재시도할 수 있다. 중단된 항목은 처음부터 다시 시작하며 이미 끝난 항목은 유지한다. | [대기열](https://github.com/fvgozak/ScoreVideo-Studio/blob/85d0e98/static/batch-render-v20713.js), [브라우저 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/85d0e98/tests/validate_queue_controls_v207175.py) |

확인한 것: 대기열·다운로드·빠른 출력 회귀 검사와 기존 렌더링·프로젝트 상태·번역·정적 빌드 검사가 통과했다. Chromium에서 실제 다운로드와 화면 조작을 확인했지만 영상 렌더러는 모의 구현을 사용했다. 실제 곡의 전곡 MP4 인코딩과 장치별 성능은 이번에 측정하지 않았다.

## 2026-12-06 — 공개 페이지와 출력 경로 진단

스튜디오 바깥에서 사용법을 찾을 수 있도록 소개·기능·가이드·저널 페이지를 만들었다. 일괄 출력에는 후보 설정을 짧게 비교하고 검증한 뒤 전체 영상을 만드는 경로와 원인 분석용 진단을 추가했다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/47b88fc).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 공개 사이트·저널 | 소개·기능·가이드 페이지를 한국어·영어·일본어로 제공한다. 저널은 세 언어 Markdown 원본에서 페이지·사이트맵을 생성하며, 초안은 공개하지 않는다. 공유 이미지, 검색 메타데이터와 크롤러 파일도 정적 빌드에 넣었다. | [사이트 페이지](https://github.com/fvgozak/ScoreVideo-Studio/tree/47b88fc/site), [저널 생성기](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/scripts/build_journal.py), [정적 빌드](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/scripts/build_pages_static.py) |
| 일괄 출력·진단 | 5초 또는 10초 구간에서 인코더·전달 방식·대기열·SVG 준비 경로를 비교한다. 후보 MP4의 일부 프레임을 다시 디코딩해 원본 샘플과 비교하고, 통과한 설정으로 전체 출력을 시도한다. 검증된 설정은 조건을 다시 확인한 뒤 재사용하며 실패 시 기준 경로로 돌아간다. 개별 파이프라인 진단과 독립 인코더 검사 화면도 넣었다. | [일괄 출력](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/static/batch-render-v20713.js), [MP4 샘플 검증](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/static/offline/adaptive-quality-v20717.js), [인코더 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/static/encoder-benchmark-v207162.mjs) |
| 악보·GPU 경로 | 긴 악보 SVG의 자원 사용과 절단 구간을 더 자세히 기록하고, 안전한 도형에만 공간 인덱스를 적용한다. 결과 픽셀이 원본 경로와 다르면 중단한다. 건반 WebGL 경로의 반복 상태 조회도 줄이고 렌더링 단계별 수치를 남긴다. | [SVG 합성](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/static/gpu-composer.js), [건반 렌더러](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/static/dynamic-fx/renderer.js), [브라우저 출력](https://github.com/fvgozak/ScoreVideo-Studio/blob/47b88fc/static/offline/offline.js) |

확인한 것: 적응형 출력·진단·SVG·건반 렌더링 회귀 검사, 저널 원본과 24개 공개 페이지의 주소·링크·사이트맵 검사, 세 언어 키와 Pages 빌드가 통과했다. Chromium에서 실제 OSMD 악보와 도형 예제의 SVG 픽셀 일치 및 불일치 차단을 확인했다. 실제 곡의 전곡 MP4 출력 속도와 화질을 여러 장치에서 비교한 결과는 이번 기록에 포함하지 않았다.

## 2026-12-02 — 일괄 출력 진단과 Pages 작업 화면

일괄 출력이 멈춘 것처럼 보일 때 어느 단계에서 시간이 걸리는지 확인할 수 있게 했다. 중단·정리 과정이 불확실하면 다음 곡을 시작하지 않도록 대기열도 손봤다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/9c1d013).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 진행 진단 | 전체·현재 작업 시간, 단계, 완료 프레임 수, 진행 변화가 없는 시간과 브라우저 JS 힙 사용량을 표시한다. 결과 JSON에는 시도별 단계·시간·오류·정리 결과를 남긴다. JS 힙 수치는 GPU나 전체 메모리 사용량을 뜻하지 않는다. | [대기열·진단](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/static/batch-render-v20713.js), [작업 화면](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/static/index.html) |
| 중단·정리 | 작업 중단 요청 뒤 출력 작업이 끝나지 않거나 임시 작업 화면 정리를 확인할 수 없으면 다음 곡으로 넘어가지 않는다. 저장에 실패한 부분 파일도 삭제를 시도하고, 삭제 실패를 별도로 알린다. | [대기열](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/static/batch-render-v20713.js), [작업 화면 정리](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/static/app.js) |
| Cloudflare Pages | 일괄 출력용 작업 화면은 같은 사이트의 iframe으로 연다. 새 정적 빌드에 `X-Frame-Options: SAMEORIGIN` 헤더를 넣고, 이전 빌드의 `DENY` 헤더를 바꾸는 도구를 추가했다. 외부 사이트에서 프레임으로 여는 설정은 추가하지 않았다. | [기본 헤더](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/deployment/cloudflare/_headers), [정적 빌드](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/scripts/build_pages_static.py), [기존 헤더 수정](https://github.com/fvgozak/ScoreVideo-Studio/blob/9c1d013/scripts/configure_batch_cloudflare_frame_v207133.py) |

확인한 것: 대기열 진단·재시도·정리 실패 처리, 헤더 수정과 새 체크아웃의 정적 빌드, 세 언어 번역 키 검사가 통과했다. Chromium에서 파일 드롭, 작업 화면 분리, OPFS 파일 저장, 기존 파일명 보호를 확인했다. Chromium 출력 검사는 모의 렌더러를 사용했으며 실제 곡의 연속 MP4 출력은 이번에 확인하지 않았다.

## 2026-12-01 — 프로젝트 파일 작업과 출력 정리

파일을 넣고 기존 프로젝트를 고치는 흐름을 손봤다. 여러 프로젝트를 차례로 출력하는 기능을 추가했고, 긴 악보를 확대해 출력할 때 SVG를 나누는 경로도 바꿨다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/dec749c).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 파일·프로젝트 | 악보·MIDI·음원과 `.scoremotion` 파일을 드롭으로 받는다. 파일 형식과 크기를 먼저 확인한다. 프로젝트 안의 악보·MIDI·음원·배경·팔레트 이미지를 교체하고 직전 교체를 되돌릴 수 있다. 오래된 프로젝트에서 배경 이미지 자체는 남았지만 이름 정보가 비어 있던 경우도 복구한다. | [파일 입력](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/file-drop-v207122.js), [로컬 프로젝트](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/local-projects.js), [아카이브](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/project-io.js) |
| 일괄 출력 | 여러 `.scoremotion` 파일을 별도 작업 화면에서 하나씩 열어 MP4로 저장한다. 기존 프로젝트 저장소와 작업 화면의 상태를 분리하고, 같은 이름의 결과 파일은 덮어쓰지 않는다. 실패한 작업의 재시도, 일시정지, 취소와 결과 보고서를 넣었다. | [작업 대기열](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/batch-render-v20713.js), [출력 연결](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/app.js) |
| 악보·출력 성능 | 긴 악보 SVG를 필요한 구간으로 잘라 래스터화하고, 다음 프레임의 악보 이미지를 미리 준비할 수 있게 했다. 인코딩 대기열 범위와 캐시·디코딩 진단값을 추가했다. 출력 중단·완료 뒤 자원 정리도 보강했다. | [SVG 합성](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/gpu-composer.js), [브라우저 출력](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/offline/offline.js) |
| 타건 충격 | 타건 음을 고르고 자동 충격 후보를 곡 안에서 확인·수정할 수 있게 했다. 트리거·강도·스타일을 조절하고 개별 이벤트를 제외하거나 복원한다. 건반 타건의 시간축을 사용하며 미리보기와 출력에 같은 충격 설정을 전달한다. | [충격 계산](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/cinematic/impact-shake-v20531.js), [이벤트 편집](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/cinematic/impact-event-editor-v2078.js) |
| BIT 모드 정리 | 11월 27일에 넣었던 픽셀아트 BIT 모드를 제거했다. 예전 프로젝트는 열 수 있지만 저장할 때 `extensions.bit_mode` 값은 제외한다. 다른 확장 값과 `project.json`의 `schema_version: 1`은 유지한다. | [프로젝트 상태](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/static/app.js), [호환 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/dec749c/tests/test_bit_removal_v20710.cjs) |

확인한 것: 파일 교체·드롭, 일괄 출력 대기열, BIT 제거, 카메라 충격, 프로젝트 저장 왕복, SVG 합성·출력 파이프라인, 세 언어 키와 정적 빌드 검사가 통과했다. 브라우저에서 번역 상태와 출력 문구도 확인했다. 여러 실제 곡의 일괄 MP4 출력과 전곡 화면 비교는 별도 확인이 필요하다.

## 2026-11-30 — 카메라 조작, 멜로디 추적, 악보 발광

카메라 이동과 음표 포인트 설정을 한 화면에서 다루기 쉽게 정리했다. 멜로디를 따라가는 세로 구도와 타건 충격, 트릴 발광을 추가했고, 화면 구도는 분석 결과를 보고 직접 적용하도록 만들었다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/f2302e6).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 카메라 설정·충격 | 기본 카메라와 음표 포인트 사용 여부를 나눠 표시하되 기존 저장값은 유지한다. Continuous View의 수동 포인트 충격과 Smooth Flow의 선택형 자동 충격은 악보·건반을 포함한 화면 전체에 적용한다. 자동 충격은 강한 저음 옥타브 타건을 기준으로 제한한다. | [설정 연결](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/cinematic/camera-controls-v2052.js), [충격 계산](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/cinematic/impact-shake-v20531.js) |
| 멜로디 구도 | 기존 다섯 가지 멜로디 분석 방식을 같은 입력으로 비교하는 읽기 전용 도구를 추가했다. 자동 분석·특정 성부·선율 이어받기 중 대상을 고르면, 싱글라인 카메라의 세로 위치를 제한된 범위에서 조정한다. 기존 줌과 화면 경계를 우선한다. | [분석 도구](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/cinematic/melody-analyzer-v2053.js), [구도 추적](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/cinematic/melody-tracking-v2054.js), [선율 이어받기](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/cinematic/melody-relay-v2055.js) |
| 트릴 발광 | 악보에 명시된 트릴과 같은 MIDI 트랙·채널의 교대 타건이 확인되면 음표 머리 빛을 실제 타건 시각에 맞춘다. 정렬과 카메라에 쓰는 원래 음표 목록은 바꾸지 않는다. | [발광 이벤트](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/score-core.js), [회귀 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/tests/test_trill_light.cjs) |
| 화면 구도 제안 | 16:9·1:1·9:16 악보 영역의 줌과 여백을 계산해 제안한다. 분석만으로 설정은 바뀌지 않는다. 적용 뒤 공간 검증에 실패하면 이전 설정으로 돌아가며, 성공한 적용도 되돌릴 수 있다. | [제안 계산](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/cinematic/adaptive-composition-v206.js), [화면 연결](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/app.js) |
| 확대 출력·저장 | 카메라 확대 중에는 악보 SVG를 고정된 원본 격자로 나눠 출력 캐시 키의 변동을 줄인다. 새 카메라 설정 다섯 개와 특수 상태를 프로젝트에 저장한다. `project.json`의 `schema_version`은 1 그대로다. | [출력 합성기](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/static/gpu-composer.js), [상태 왕복 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/f2302e6/tests/test_project_state_roundtrip.mjs) |

확인한 것: 새 카메라·멜로디·트릴·구도 검사와 기존 악보·GPU 합성·프로젝트 저장 검사가 통과했다. 멜로디 분석은 이름표가 있는 합성 예제 여섯 가지와 Dream Journey MIDI 타건 1,557개를 확인했다. 실제 곡 MIDI에는 정답 선율 이름표가 없어 정확도를 뜻하는 수치는 내지 않았다. 브라우저 저장·렌더링 검사 13개가 통과했고 1개는 건너뛰었다. 세 언어 번역 키와 정적 배포 빌드도 확인했다. 실제 곡의 전곡 MP4 화면과 카메라 움직임을 눈으로 비교하는 검사는 이번에 하지 않았다.

## 2026-11-30 — 영상용 악보 흐름과 카메라

싱글라인 악보에서 연주 속도에 따라 마디가 너무 빨리 지나가거나 카메라가 갑자기 움직이는 부분을 손봤다. 악보 간격과 카메라 이동을 별도로 조절하고, 프레이즈 분석 결과는 확인한 뒤에만 포인트로 적용한다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/48b174e).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 음악 구조·간격 | 악보 마디, 음표 밀도, 쉼표, 실제 연주 시간과 조판 폭을 읽는 진단을 추가했다. Cinematic Balanced·Continuous Flow는 싱글라인에서 연주 시간에 비해 좁은 마디만 제한적으로 넓힌다. 조판 후 음표 수·오선 위치·폭 증가를 검증하고, 시간 정보나 반복 구조가 불확실하면 원본 간격으로 복귀한다. | [구조 분석](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/cinematic/musical-structure-v201.js), [적응형 간격](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/cinematic/spatial-layout-v204.js) |
| 카메라 이동 | Smooth Flow는 싱글라인 악보의 스크롤 경로를 부드럽게 만든다. Continuous View는 그 이동을 유지하며 기존 자동·수동 음표 포인트에서 줌 연출을 더한다. 새 모드에서도 미리보기와 출력이 같은 카메라 코드를 쓰도록 연결했다. | [이동 경로](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/cinematic/smooth-camera-v202.js), [포인트 연출](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/cinematic/camera-continuity-v2051.js) |
| 프레이즈 포인트 | 프레이즈 경계, 템포 변화, 클라이맥스·종지 후보를 분석해 미리 보여준다. 분석만으로 프로젝트는 바뀌지 않으며 적용 버튼을 누르면 기존 포인트를 남긴 채 새 포인트를 추가한다. 프로젝트나 설정이 분석 뒤 바뀌면 적용을 막는다. | [후보 계산](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/cinematic/phrase-direction-v205.js), [적용 화면](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/app.js) |
| 저장·호환 | 새 간격은 기존 설정에, 카메라 모드는 기존 장면 설정에 저장한다. 예전 프로젝트의 기본 간격과 카메라 선택은 유지하고 `project.json`의 `schema_version`은 1 그대로다. 로컬 패치 복사본은 Git 추적에서 제외했다. | [무대 설정](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/static/stage-runtime.js), [회귀 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/48b174e/tests/test_spatial_layout_v204.cjs) |

확인한 것: 여섯 가지 새 기능 검사가 통과했다. Chromium에서 8마디·음표 88개를 유지하며 두 영상용 간격이 적용됐고 폭 증가는 각각 약 8.9%, 10.8%였다. 시간 정보가 빠진 경우에는 기본 조판으로 복귀했다. 기존 악보·합성기·프로젝트 저장 검사와 브라우저 저장·렌더링 검사 13개도 통과했다(1개 건너뜀). 세 언어 번역 키, JavaScript·Python 구문, 정적 배포 빌드도 확인했다. 실제 곡의 전곡 MP4와 카메라 움직임을 눈으로 비교하는 검사는 이번에 하지 않았다.

## 2026-11-30 — OSMD 조판과 악보 간격 조정

악보 기호와 간격을 손보면서 OSMD 번들을 2.3.1로 올렸다. 새 버전의 SVG 구조에 맞춰 미리보기와 출력에서 쓰는 악보 처리 코드를 함께 고쳤다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/3865dd2).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| 악보 간격 | 원본·조밀·여유 프리셋을 추가했다. OSMD 조판 전에 음표와 오선 간격 규칙을 적용하고, 다시 원본으로 고르면 기본값으로 돌아간다. 선택값은 프로젝트에 저장하며 기존 프로젝트는 원본 간격으로 연다. `schema_version`은 1 그대로다. | [간격 규칙](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/layout-director-v14.js), [브라우저 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/tests/test_layout_director_browser_v14.py) |
| 기호와 빔 | 템포 표시에 쓰는 음표 기호를 Bravura Text·Petaluma Text 윤곽으로 그린다. MusicXML의 빔·기둥 방향과 페달·슬러·타이·옥타브 기호가 조판 결과에 남았는지 살펴볼 수 있는 진단 코드를 넣었다. 진단 결과는 시각적 정확성의 최종 판정으로 쓰지 않는다. | [템포 기호](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/music-glyph-v11.js), [빔 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/beam-fidelity-v12.js), [기호 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/notation-fidelity-v13.js) |
| OSMD·SVG 호환 | 번들 OSMD를 2.3.1로 바꾸고 병합된 SVG에서 음표 머리·기둥·빔·오선이 `path` 자체에 표시되는 경우를 처리했다. 악보 편집, 선 스타일, 정적 악보 출력에도 같은 구조 대응을 넣었다. 이전 버전의 Petaluma 글꼴 연결은 새 번들에 다시 적용했다. | [조판 연결](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/score-core.js), [출력 악보](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/offline/score-static-heads.js), [SVG 비교 도구](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/tools/osmd-svg-v15/lab.js) |
| 성능 확인 도구 | 미리보기 진행 간격, 음표 머리 수, 출력 인코더 기록과 복귀 상태를 필요할 때만 수집하는 진단 스크립트를 추가했다. MP4 파일의 코덱·길이·프레임 수를 확인하는 로컬 도구도 넣었다. | [안정성 진단](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/static/osmd-stability-v16.js), [MP4 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/3865dd2/scripts/verify_mp4_stability_v16.py) |

확인한 것: Chromium에서 8마디 합성 악보의 간격 세 가지를 페이지·싱글라인 모드로 비교했다. 원본 설정의 위치와 음표 80개가 유지됐고, 조밀/여유 간격도 적용됐다. SVG 병합 비교에서는 음표 88개의 모델 연결과 위치가 같았고 노드 수가 약 27–28% 줄었다. 다만 기존 하위 `path` 선택자는 새 구조에서 달라져 비교 도구가 호환성 경고를 냈다. 변경한 선택자와 악보 편집·출력 경로를 검사했고, 프로젝트 상태 왕복, 기존 렌더링 회귀 검사 13개(1개 건너뜀), JavaScript·Python 구문 검사, 세 언어 번역 키 및 정적 빌드가 통과했다. 실제 곡의 전곡 MP4 시각 비교는 이번에 하지 않았다.

## 2026-11-29 — 반복 악보 상태, 실연 음원 동기화, 조판 스타일

반복 구간을 다시 연주할 때 악보의 기호 상태가 앞 구간에서 넘어오는 문제를 이어서 고쳤다. 직접 녹음한 연주 음원은 MIDI와 시간축을 맞추고, 악보 디자인은 선과 재질까지 조절할 수 있게 했다. [이번 소스 변경 전체 보기](https://github.com/fvgozak/ScoreVideo-Studio/commit/3d91c3b).

| 영역 | 바꾼 내용 | 코드 |
| --- | --- | --- |
| MusicXML 반복 전개 | 반복 진입 지점에서 음자리표에 더해 조표·박자·분할값·이조 상태를 복원한다. 악보에 표시하는 템포와 8va 기호도 다시 맞춘다. 원본 MusicXML과 MIDI는 그대로 두고 재생용 파생 악보만 바꾼다. 예전에 저장한 파생 악보는 이전 전개 결과와 정확히 일치하고 기호 편집 충돌이 없을 때만 교정한다. | [반복 상태 처리](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/local-project-codec.js), [브라우저 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/tests/test_musicxml_repeat_state_browser_v11.py) |
| 실연 음원 동기화 | 음원의 시작점과 음높이 정보를 MIDI·악보와 대조해 시간 대응점을 만든다. 결과를 파형에서 확인하고 앵커를 직접 고치거나 구간을 잠근 뒤 뒤쪽만 다시 분석할 수 있다. 원본 오디오와 MIDI는 수정하지 않는다. 분석 결과와 수동 수정값을 프로젝트 및 ZIP에 저장한다. | [동기화 분석](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/performance-sync.js), [파형 편집기](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/performance-editor.js) |
| 악보 조판 | Petaluma 글꼴 윤곽, 오선·기둥·빔의 굵기, 거칠기, 잉크·연필·분필 질감과 발광을 추가했다. 기본 디자인을 고르거나 내 프리셋을 저장·가져올 수 있다. 미리보기에서 보이지 않는 악보 요소는 그리기를 줄인다. 미리보기와 출력은 같은 조판 설정을 읽는다. | [조판 스타일](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/engraving-style.js), [프리셋](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/engraving-presets-v15.js), [글꼴 연결](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/music-font.js) |
| 배포·호환성 | Petaluma 윤곽 데이터, 수정된 OSMD 파일과 라이선스 고지를 저장소에 포함했다. 새로 복제한 저장소에서도 같은 조판 경로를 쓸 수 있다. 기존 프로젝트는 기본 설정으로 열리고 `project.json`의 `schema_version`은 1을 유지한다. | [OSMD 파일](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/static/vendor/opensheetmusicdisplay.min.js), [상태 왕복 검사](https://github.com/fvgozak/ScoreVideo-Studio/blob/3d91c3b/tests/test_project_state_roundtrip.mjs) |

확인한 것: 반복 악보의 속성·템포·옥타브 상태를 합성 악보와 Chromium OSMD 조판으로 검사했다. 실연 동기화는 합성 신호와 저장소의 예제 WAV·MIDI, 수동 잠금, 프로젝트 ZIP 왕복으로 확인했다. 조판 모듈·프로젝트 저장 검사, 기존 악보/합성기 회귀 검사, JavaScript 구문과 세 언어의 번역 키, Cloudflare Pages 정적 빌드도 통과했다. 실제 녹음 전곡과 완성 MP4의 눈대중 비교는 이번 검사에 포함하지 않았다.

## 2026-11-28 — 반복 악보의 음자리표 복원

브라우저에서 반복 악보를 MIDI 연주 순서로 펼칠 때, 두 번째로 돌아간 마디에 이전 구간의 음자리표가 남을 수 있었다. 반복 진입 지점마다 원본 마디의 음자리표를 다시 확인해 필요한 경우에만 넣는다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 새 프로젝트 | 반복 전개 중 각 오선의 음자리표 상태를 따로 추적한다. 대상 마디 앞에 음자리표가 명시돼 있다면 그대로 두고, 빠진 경우에만 원본 상태를 복원한다. 음높이·박자·MIDI 정렬은 바꾸지 않는다. | [8f7b197](https://github.com/fvgozak/ScoreVideo-Studio/commit/8f7b197) |
| 기존 프로젝트·가져오기 | 예전에 저장된 파생 악보가 **교정 전 반복 전개 결과와 정확히 일치할 때만** 메모리에서 교정한다. 원본 MusicXML은 유지하고, 같은 파생 악보를 가리키는 기호 편집 식별값만 새 악보에 맞춘다. 다른 수정이 들어간 악보는 그대로 둔다. 저장 형식 `schema_version`은 1을 유지했다. | [8f7b197](https://github.com/fvgozak/ScoreVideo-Studio/commit/8f7b197) |
| 검증 | 반복 악보 fixture에서 IndexedDB 읽기·가져오기와 실제 Chromium OSMD 조판을 확인하는 검사를 저장소에 추가했다. | [8f7b197](https://github.com/fvgozak/ScoreVideo-Studio/commit/8f7b197) |

확인한 것: 8마디로 펼친 합성 악보의 반복 진입 마디에서 낮은음자리표가 높은음자리표로 복원됐다. 원본 악보, 음표 분석, 기호 편집값과 저장 설정이 유지됐고, 수정된 파생 악보는 자동 교정하지 않았다. 기존 반복 악보 검사 8개, 프로젝트 ZIP 검사, JavaScript 구문 검사와 Cloudflare Pages 빌드도 통과했다. 저장소에 남긴 브라우저 검사는 IndexedDB 거래를 모의하고 실제 OSMD 조판을 사용한다. 전체 앱의 MP4 출력은 이번에 다시 확인하지 않았다.

## 2026-11-28 — 악보 곡선 편집, 낙하 노트, MP4 시작 검사

악보 편집에서 빠졌던 일부 글자와 곡선 기호를 더 다룰 수 있게 했다. 낙하 노트는 화면 위쪽 경계에서 내려오기 시작하게 맞췄고, 브라우저 MP4는 시작 버튼을 누를 때 현재 설정으로 인코더 지원 여부를 다시 확인한다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 악보 편집 | 원본 악보의 음표·마디 정보로 연결되는 슬러, 타이, 크레셴도·디미누엔도 선의 이동·곡률 조절을 넣었다. 놓쳤던 일반 텍스트도 식별할 수 있는 경우에만 편집 대상으로 잡는다. 여러 기호의 가장자리·중심 정렬과 균등 간격 배치를 추가하고, 잘림 경고는 실제 악보 범위를 기준으로 계산한다. | [e6f5cf0](https://github.com/fvgozak/ScoreVideo-Studio/commit/e6f5cf0) |
| 악보 그리기 효과 | 그리기 효과를 켠 프로젝트에서도 편집하는 동안 전체 악보를 잠시 보여준다. 편집을 끝내거나 재생·출력하면 원래 효과로 돌아간다. 출력 합성기의 악보 캐시도 편집 상태에 맞춰 갱신한다. | [e6f5cf0](https://github.com/fvgozak/ScoreVideo-Studio/commit/e6f5cf0) |
| 낙하 노트 | 화면 비율·카메라 기울기·확대·세로 위치에 따라 보이는 화면 상단을 계산해 낙하 시작점을 맞춘다. 상승 노트의 기존 속도와 이동 범위는 유지했다. | [e6f5cf0](https://github.com/fvgozak/ScoreVideo-Studio/commit/e6f5cf0) |
| 브라우저 MP4 | 백그라운드 지원 확인이 실패했어도 시작 버튼에서 현재 해상도·FPS·비트레이트를 다시 검사한다. 검사 실패 시 이유를 출력 탭에 남기고 다시 시도할 수 있게 했다. 로컬 서버의 호환 출력 경로는 유지했다. | [e6f5cf0](https://github.com/fvgozak/ScoreVideo-Studio/commit/e6f5cf0) |
| 저장소 | 이전 `light_bounce` 패치 묶음과 작업 백업을 로컬에 남기되 Git 추적에서는 제외했다. | [e6f5cf0](https://github.com/fvgozak/ScoreVideo-Studio/commit/e6f5cf0) |

확인한 것: 낙하 경계 2,592개 조합, MP4 지원 확인·재시도·취소, 기존 악보 저장·GPU 합성·프로젝트 ZIP 검사가 통과했다. Chromium에서 작은 예제의 악보 그리기 중 편집 전환을 확인했고, Dream Journey에서는 편집 대상 58개 중 타이 8개가 잡혔다. 타이 곡률 변경은 SVG 경로와 저장 상태에 반영됐다. 한국어·영어·일본어 문구와 Cloudflare Pages 빌드도 확인했다. 전곡 MP4 출력과 모든 곡선 종류의 화면상 조작은 이번에 다시 확인하지 않았다.

## 2026-11-27 — 악보 기호 편집과 해상도별 확대

악보에 표시된 글자와 기호를 영상 화면에서 직접 옮기거나 숨길 수 있게 했다. 출력 해상도를 바꿔도 편집 중 보던 악보 확대가 갑자기 달라지지 않도록 미리보기 기준 크기도 따로 저장한다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 악보 편집 | 나타냄말·템포·셈여림표·악기 이름·마디 번호·운지·페달 기호 중 악보 원본과 정확히 연결되는 요소를 선택해 이동, 크기 조절, 숨김·복원한다. 글자 편집, 정렬, 검색, 실행 취소도 넣었다. 연결이 모호한 기호는 편집 대상에서 뺐다. | [3529028](https://github.com/fvgozak/ScoreVideo-Studio/commit/3529028) |
| 저장·출력 | 기호별 수정값을 `extensions.score_editor`에 저장하고 미리보기와 출력 악보에 적용한다. `.scoremotion`을 다시 열 때 MusicXML 머리말이 정리돼도 같은 악보로 확인된 경우에만 편집값을 연결한다. `schema_version`은 1 그대로다. | [3529028](https://github.com/fvgozak/ScoreVideo-Studio/commit/3529028) |
| 확대·화면 | 프로젝트의 미리보기 기준 크기를 출력 화질과 분리했다. 화질을 바꾸거나 내보내기 화면을 준비해도 악보 확대 기준을 유지한다. 쓰지 않는 확대 초기화 버튼은 화면에서 숨기고 기존 확대 조작은 남겼다. | [3529028](https://github.com/fvgozak/ScoreVideo-Studio/commit/3529028) |
| 언어 | 악보 편집 화면의 문구를 한국어·영어·일본어에 추가했다. 로컬 서버에서 URL로 읽은 악보도 편집 대상과 연결되도록 했다. | [3529028](https://github.com/fvgozak/ScoreVideo-Studio/commit/3529028) |

확인한 것: 새 프로젝트 ZIP·MusicXML 식별·해상도 검사와 기존 악보·GPU 합성·프로젝트 저장 회귀 검사가 통과했다. Chromium에서 예제 악보의 편집 대상 네 개를 찾았고, 브라우저 전용 모드와 로컬 서버 모드 모두에서 편집값이 프로젝트 상태와 출력 설정에 들어가는 것을 확인했다. 세 언어의 편집 문구 50개도 맞춰 확인했고 Cloudflare Pages 빌드가 통과했다. 이번에는 전곡 MP4를 다시 출력하거나 악보 편집 전후의 출력 픽셀을 비교하지 않았다.

## 2026-11-27 — BIT 픽셀아트 모드

악보와 건반이 있는 무대 전체를 픽셀아트로 볼 수 있게 상단에 BIT 스위치를 넣었다. 픽셀 크기를 바꿔 미리보고, 출력할 때도 같은 최종 화면 효과를 쓴다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 미리보기·출력 | 무대 합성 결과에 픽셀 효과를 적용한다. 전환 중에는 픽셀 크기가 부드럽게 바뀌고, 출력에는 선택한 크기를 고정해서 쓴다. 편집 화면 자체에는 효과를 씌우지 않는다. | [0c5c3e8](https://github.com/fvgozak/ScoreVideo-Studio/commit/0c5c3e8) |
| 프로젝트 저장 | BIT 켜짐 상태와 픽셀 크기를 `extensions.bit_mode`에 저장·복원한다. 기존 프로젝트는 기본값으로 열리며 `schema_version`은 1 그대로다. | [0c5c3e8](https://github.com/fvgozak/ScoreVideo-Studio/commit/0c5c3e8) |
| 출력 중 정리 | 출력이 시작되면 BIT 미리보기를 멈추고, 출력 합성기를 닫을 때 사용한 리소스를 해제한다. 로컬 서버 MP4 경로에서 BIT를 켠 채 출력하려 하면 브라우저 MP4 경로를 안내한다. | [0c5c3e8](https://github.com/fvgozak/ScoreVideo-Studio/commit/0c5c3e8) |

확인한 것: BIT 상태의 프로젝트 ZIP 왕복, JavaScript 구문, Cloudflare Pages 빌드가 통과했다. Chromium 브라우저 전용 모드에서 BIT 켜기·끄기, 픽셀 크기 변경, 출력 합성기 한 프레임(1920×1080, Canvas 경로)을 확인했다. 이번 확인에는 전곡 MP4 출력과 WebGL 경로의 시각 비교를 넣지 않았다.

## 2026-11-27 — 이미지 색상과 프로젝트별 팔레트

이미지를 넣었는데 추천 색이 사진의 실제 색과 멀어지는 경우가 있었다. 사진에서 대표 색을 다시 고르고, 추천 디자인을 적용한 뒤 다른 프로젝트를 열어도 이전 색이 섞이지 않게 했다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 색상 추출 | 이미지 픽셀을 OKLab 공간에서 묶어 대표 색 다섯 개를 고른다. 그 색으로 대비를 확인한 악보 디자인 네 가지를 만든다. 선명한 디자인의 건반 빛은 눈부시지 않게 조정했다. | [eb32fe5](https://github.com/fvgozak/ScoreVideo-Studio/commit/eb32fe5) |
| 프로젝트 색상 | 악보와 건반의 그라데이션을 선택한 이미지 색에 맞춘다. 팔레트는 프로젝트마다 따로 두고 `extensions.palette_snapshot`에 저장해 `.scoremotion` 파일을 다시 열어도 복원한다. `schema_version`은 1을 유지했다. | [eb32fe5](https://github.com/fvgozak/ScoreVideo-Studio/commit/eb32fe5) |
| 화면 | 배경 이미지를 먼저 고르고, 별도의 색상 참고 이미지는 펼침 영역에서 넣게 했다. 색상 안내 문구를 한국어·영어·일본어에 맞췄다. | [eb32fe5](https://github.com/fvgozak/ScoreVideo-Studio/commit/eb32fe5) |
| 회귀 검사 | 새 색상 추출·프로젝트 복원 검사를 넣고, 수동 투명도 보존과 현재 모듈 로딩 방식에 맞게 이전 검사를 고쳤다. | [eb32fe5](https://github.com/fvgozak/ScoreVideo-Studio/commit/eb32fe5) |

확인한 것: 새 색상 계산·건반 밝기·프로젝트 ZIP 검사, 기존 팔레트·건반·아카이브 검사, 브라우저 저장 검사가 통과했다. Chromium에서 테마 디자인을 적용한 뒤 저장·새로고침 복원을 확인했고, 예제 표지 이미지에서는 대표 색 다섯 개와 디자인 네 가지가 생성됐다. Cloudflare Pages 정적 빌드도 통과했다. 이번 변경으로 전곡 MP4를 다시 출력하지는 않았다.

## 2026-11-27 — MP4 합성기의 빛 효과와 레이어 정리

미리보기에서 보이는 악보의 빛이 MP4 합성 과정에서 흐려지거나 빠질 수 있어 합성 경로를 다시 손봤다. 음표마다 색이 달라도 같은 모양은 한 번 만든 마스크를 재사용하게 했다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 음표 발광 | 악보 음표 머리 모양을 흰색 마스크로 만들고, 실제 색은 스프라이트에 입힌다. 위치가 다른 같은 모양은 마스크를 공유하고 흐림 반경만 단계별로 구분한다. | [8f2f330](https://github.com/fvgozak/ScoreVideo-Studio/commit/8f2f330) |
| 합성 순서 | 배경 분위기 빛, 건반, 악보, 커서, Pixi 악보 발광, 무대 효과, 제목 순서를 미리보기와 맞췄다. Pixi 발광은 2D 미러를 거쳐 합성해 WebGL 캔버스 전달 문제를 피한다. | [8f2f330](https://github.com/fvgozak/ScoreVideo-Studio/commit/8f2f330) |
| 캐시·정리 | 음표 마스크와 커서·제목 효과 캐시에 용량·항목 제한을 두고 출력이 끝나면 전용 스프라이트와 텍스처를 정리한다. 진단값도 출력 기록에 남긴다. | [8f2f330](https://github.com/fvgozak/ScoreVideo-Studio/commit/8f2f330) |

확인한 것: 새 합성기 검사에서는 12,000프레임 동안 음표 마스크 72,002회 요청에 디코딩 6회였다. 기존 GPU 정리·건반 출력·MP4 진단 검사도 통과했다. Chromium에서 예제 악보 15개 음표가 있는 무대를 한 프레임 합성했고, 음표 마스크와 Pixi 발광 미러 경로를 확인했다. Cloudflare Pages 빌드도 통과했다. 이번 확인에는 전곡 MP4 출력과 미리보기·출력 픽셀 비교를 넣지 않았다. 자세한 범위는 [QA 기록](docs/qa/GPU_COMPOSER_PARITY_2026-11-27.md)에 남겼다.

## 2026-11-26 — 브라우저 악보 정렬과 멜로디 강조 베타

악보와 MIDI가 같은 곡이어도 장식음이나 루바토가 들어가면 타건 시점이 어긋났다. 기존 정렬을 남겨 두고 다른 방식들을 나란히 시험할 수 있게 했다. 멜로디 강조는 모든 음표가 같은 강도로 빛날 때 선율이 묻히는 문제에서 시작했다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 악보·MIDI 정렬 | V1을 남겨 두고 박자 기반 V2-A, 실연 MIDI를 위한 V2-B, 느린 아르페지오까지 보는 V2-C를 넣었다. 자동 선택도 붙였다. 원본 MIDI 타이밍은 건드리지 않는다. 분석이 한계에 걸리거나 Worker가 실패하면 V1 결과와 검토 경고를 보여준다. | [6ba5a00](https://github.com/fvgozak/ScoreVideo-Studio/commit/6ba5a00) |
| 프로젝트 작업 | 브라우저에서 정렬 방식을 고르고 기존 프로젝트를 다시 분석할 수 있게 했다. 재분석할 때 음원·MIDI·선택된 악보 파일은 그대로 두고 정렬 결과만 갱신한다. 확인이 필요한 마디도 보여준다. | [6ba5a00](https://github.com/fvgozak/ScoreVideo-Studio/commit/6ba5a00) |
| 멜로디 강조 | MusicXML·MIDI 음표를 브라우저에서 분석하는 V1과 실험용 V2-A/B/C/D를 넣었다. 설정은 프로젝트의 `extensions.melody_highlight`에 저장하고 미리보기와 영상 출력에 같이 쓴다. 음표별 수동 교정 화면은 아직 없다. | [6ba5a00](https://github.com/fvgozak/ScoreVideo-Studio/commit/6ba5a00) |
| 화면·언어 | 멜로디 효과 패널을 넣으면서 기존 Score FX와 오선 색상 설정의 위치를 바로잡았다. 정렬 화면 문구는 한국어·영어·일본어로 추가했다. | [6ba5a00](https://github.com/fvgozak/ScoreVideo-Studio/commit/6ba5a00) |
| 이전 기록 | 날짜별 기록의 범위와 초기 항목 형식을 맞추고 빠진 커밋 링크를 채웠다. | [17d90b6](https://github.com/fvgozak/ScoreVideo-Studio/commit/17d90b6) |

확인한 것: 새 정렬·멜로디 JavaScript 검사 11개, 브라우저 저장·정렬 Python 검사 7개, 출력 프레임·GPU 정리 검사, JavaScript 구문 검사와 Cloudflare Pages 빌드가 통과했다. 예제 Dream Journey에서는 자동 정렬이 악보 음표 1,559개 중 1,542개를 연결했다. 연결 개수만으로 각 음표의 시점이 음악적으로 맞는지 알 수는 없다. 멜로디 V2 결과도 곡마다 미리보며 확인해야 한다.

멜로디 알고리즘은 선율 추출, 음악인지, 정보량과 반복, 그래프 경로, 성부 분리 논문을 읽으며 만들었다. [읽은 논문과 코드](docs/MELODY_RESEARCH_REFERENCES.md)를 나란히 정리했다. 악보↔MIDI 정렬 V2는 이 멜로디 분석과 별개의 작업이다.

## 2026-11-24 — 실시간 미리보기와 브라우저 MP4 오디오

MIDI 프로젝트를 열 때 전곡 음원을 먼저 만들면 기다리는 시간이 길었다. 미리보기에서는 필요한 음을 바로 재생하고, 영상 출력에서는 오디오를 나눠 만드는 쪽으로 바꿨다.

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 미리보기 | 음원 없는 MIDI를 Salamander 샘플로 바로 재생하게 했다. 재생 위치·일시정지·이동을 미리보기 시계에 맞췄고, 실시간 재생이 실패하면 WAV 경로를 쓴다. | [29d9dcf](https://github.com/fvgozak/ScoreVideo-Studio/commit/29d9dcf) |
| MP4 | 생성 음원을 짧은 PCM 구간으로 만들고 영상과 동시에 AAC 인코더로 보낸다. 업로드한 음원은 기존 디코딩 경로를 쓴다. | [29d9dcf](https://github.com/fvgozak/ScoreVideo-Studio/commit/29d9dcf) |
| 프로젝트 준비 | MIDI 프로젝트를 열 때 전곡 WAV 합성을 기다리지 않게 했다. 디코딩한 Salamander 샘플은 크기를 제한해 캐시에 둔다. | [38cacda](https://github.com/fvgozak/ScoreVideo-Studio/commit/38cacda) |
| 악보 표시 | 악보를 숨겼을 때 남던 발광 캔버스와 GPU 명령도 같이 정리한다. | [38cacda](https://github.com/fvgozak/ScoreVideo-Studio/commit/38cacda) |
| 오선별 색상 | 건반의 오선별 색상 연동을 켰다면 Random 색상보다 먼저 적용한다. 미리보기와 출력은 같은 모듈 버전을 쓴다. | [544a806](https://github.com/fvgozak/ScoreVideo-Studio/commit/544a806) |
| 브라우저 MP4 음원 | 예전 오디오 URL이 없는 브라우저 프로젝트에서도 `/api/projects/:id/audio` 경로로 음원을 읽게 했다. | [544a806](https://github.com/fvgozak/ScoreVideo-Studio/commit/544a806) |
| 문서 | 날짜별 변경 기록과 초기 v1–v15 작업 메모를 나누고 문서 안내를 정리했다. | [2e4a2e4](https://github.com/fvgozak/ScoreVideo-Studio/commit/2e4a2e4) |

확인한 것: 실시간 재생과 병렬 오디오 검사, Chromium의 IndexedDB·음원 디코딩 검사, 짧은 MIDI로 만든 1920×1080 MP4(42프레임·AAC 패킷 168개). 긴 곡은 모의 인코딩까지만 확인했다.

## 2026-11-23 — 브라우저 전용 프로젝트와 출력 정리

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 브라우저 프로젝트 | MusicXML·MIDI 분석부터 IndexedDB 저장, 파일 교체·복원, `.scoremotion` 저장·열기까지 브라우저 안에서 연결했다. `project.json`의 `schema_version`은 1로 뒀다. | [4713ac2](https://github.com/fvgozak/ScoreVideo-Studio/commit/4713ac2) |
| 배포 | Cloudflare Pages용 정적 빌드와 안내를 넣고 예전 API 프록시를 껐다. | [4713ac2](https://github.com/fvgozak/ScoreVideo-Studio/commit/4713ac2) |
| MP4 | 직접 VideoEncoder 실험 경로, 인코더 큐·패킷 적체 제어, OPFS 진단, 반복 출력 후 GPU 정리를 한 번에 묶었다. | [4713ac2](https://github.com/fvgozak/ScoreVideo-Studio/commit/4713ac2) |
| 화면·효과 | 팔레트, 오선·건반 색상, 싱글라인 악보, 입자 효과를 손보고 한국어·영어·일본어 문구를 갱신했다. | [4713ac2](https://github.com/fvgozak/ScoreVideo-Studio/commit/4713ac2) |

브라우저 프로젝트는 기기와 사이트 주소에 묶인다. 예전 브라우저 저장 형식을 새 저장소로 옮기는 코드는 이때 넣지 않았다. 프로젝트 파일과 브라우저 저장소의 차이는 [데이터 명세](docs/PROJECT_SAVE_LOAD_DATA_SPEC.md)에 적었다.

## 2026-11-19 — Cloudflare 배포와 저장소 문서

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 브라우저 전용 빌드 | API 서버 없이 돌아가는 Cloudflare 빌드와 오선별 효과 연동을 넣었다. | [c45efce](https://github.com/fvgozak/ScoreVideo-Studio/commit/c45efce) |
| 저장소 정리 | 로컬 빌드와 패치 산출물을 Git 추적에서 뺐다. | [2bc6f4d](https://github.com/fvgozak/ScoreVideo-Studio/commit/2bc6f4d) |
| 안내 문서 | 실행 방법과 README를 다시 쓰고 예전 설명을 별도 문서에 옮겼다. | [90bae02](https://github.com/fvgozak/ScoreVideo-Studio/commit/90bae02) |

## 2026-11-18 — 브라우저 오디오와 작업공간 효과

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 브라우저·배포 | 브라우저 오디오 생성, Cloudflare 베타 경로와 언어팩을 넣었다. | [8749c26](https://github.com/fvgozak/ScoreVideo-Studio/commit/8749c26) |
| 작업공간 | 동적 피아노 효과와 설정 화면을 합쳤다. | [75a4ad7](https://github.com/fvgozak/ScoreVideo-Studio/commit/75a4ad7) |

## 2026-11-16 — GPU 효과와 4K 출력

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 빛 효과 | 발광 경계와 4K 악보 확대를 보정했다. | [9339fe6](https://github.com/fvgozak/ScoreVideo-Studio/commit/9339fe6) |
| 영상 출력 | Pixi 효과와 4K WebCodecs 출력을 합쳤다. | [7b7a2c6](https://github.com/fvgozak/ScoreVideo-Studio/commit/7b7a2c6) |

## 2026-11-15 — 출력 무대와 악보 영역

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 악보 영역 | 악보 위쪽을 크롭하는 조절값을 넣었다. | [94ac01d](https://github.com/fvgozak/ScoreVideo-Studio/commit/94ac01d) |
| 건반 | 미리보기와 출력에서 건반 그림자 스프라이트를 함께 쓰게 했다. | [1a5334d](https://github.com/fvgozak/ScoreVideo-Studio/commit/1a5334d) |
| MP4 | 오프라인 MP4 출력과 최소화 시각화를 합쳤다. | [a9d187c](https://github.com/fvgozak/ScoreVideo-Studio/commit/a9d187c) |

## 2026-11-13 — 악보·피아노 작업 흐름

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 편집·출력 | 악보와 피아노를 함께 편집하고 출력하는 흐름을 만들고 MP4 렌더링을 손봤다. | [f7be3a7](https://github.com/fvgozak/ScoreVideo-Studio/commit/f7be3a7) |

## 2026-11-12 — 동기화된 낙하 음표와 건반

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 타이밍 | 악보와 피아노의 시점을 따로 미세 조정하고 타건 발광은 함께 쓰게 했다. | [f54c698](https://github.com/fvgozak/ScoreVideo-Studio/commit/f54c698) |
| 레이어 | 낙하 음표보다 악보가 위에 보이게 순서를 바꿨다. | [3fdb38b](https://github.com/fvgozak/ScoreVideo-Studio/commit/3fdb38b) |
| 낙하 음표 | 음표가 무대 상단에서 내려오게 시작 위치를 바꾸고 타건 빛을 손봤다. | [2a493e4](https://github.com/fvgozak/ScoreVideo-Studio/commit/2a493e4) |
| 초기 무대 | 악보에 맞춰 낙하 음표와 건반이 빛나는 무대를 넣었다. | [22d97c4](https://github.com/fvgozak/ScoreVideo-Studio/commit/22d97c4) |

## 2026-11-10 — 발광 범위

| 영역 | 바꾼 내용 | 커밋 |
| --- | --- | --- |
| 빛 효과 | 강도 범위를 400%까지 늘렸다. | [c5d7b02](https://github.com/fvgozak/ScoreVideo-Studio/commit/c5d7b02) |
