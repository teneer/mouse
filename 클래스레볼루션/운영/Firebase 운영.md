# Firebase 수업 운영

교사·학생·만능칠판8은 같은 Firebase HTTPS 함수에 접속한다. 학급 명단 스냅샷, 수업 상태, 응답, 평가·정산과 예약은 Firestore가 보관한다. 새 운영 경로에서 PC 파일 서비스는 파일 바이트의 저장·조회만 담당한다. 학급 홈의 이전 IndexedDB 자료와 기존 Firestore 과제 모듈은 그대로 유지된다. 통합 체크표 편집과 기존 쑥쑥점수 원장은 아직 원본 브라우저를 사용한다. 원본을 열고 명단을 연결한 교사 화면이 모둠점수·황금알의 스냅샷을 운영 서버에 보낸다.

## Firebase 설정

1. 관리자가 사용할 프로젝트와 비용 정책을 확인한다. 운영 코드는 서울 리전 asia-northeast3, 별도의 Firestore Native 데이터베이스 classroom-runtime을 사용한다. 해당 이름의 전용 DB를 먼저 생성한다. 기존 학급 데이터베이스와 규칙을 덮어쓰지 않는다.
2. 클래스레볼루션 디렉터리에서 Node.js 22와 npm ci로 의존성을 설치한다. Firebase CLI로 대상 프로젝트를 지정한다. Firebase 함수와 분 단위 예약 실행에는 해당 서비스에 필요한 IAM 권한과 결제 구성이 필요하다.
3. 관리자만 접근 가능한 임의의 긴 파일 서비스 키를 준비한다. firebase functions:secrets:set CLASSROOM_FILES_KEY --project PROJECT_ID 명령으로 등록한다. CLASSROOM_FILES_ORIGIN에는 Firebase 함수가 접근 가능한 PC 파일 서비스의 HTTPS 주소를 설정한다. 주소가 비어 있거나 PC가 꺼져도 일반 텍스트 활동은 동작한다. 비밀 키와 로컬 운영 설정은 Git에 커밋하지 않는다.
4. 이 패키지의 firebase.json으로 classroom-runtime 전용 규칙과 classroom-lessons 함수 코드베이스만 배포한다. 대상 지정 예시는 firebase deploy --only firestore:classroom-runtime,functions:classroom-lessons --project PROJECT_ID 이다. 수업 API가 학급별 권한을 검사하며, 브라우저에서 해당 DB에 직접 접근하는 규칙은 닫혀 있다.
5. 승인된 관리자의 Application Default Credentials가 준비된 환경에서 node 운영/provision.mjs PROJECT_ID CLASS_ID 를 한 번 실행한다. 영문·숫자·하이픈·밑줄 학급 ID를 사용한다. 기존 학급 ID이면 생성이 실패하여 기존 데이터를 보존한다. 터미널에 나오는 개인 링크로 교사 화면을 연다. 학생 주소는 관리에서 명단을 가져온 뒤 발급하고, 칠판 주소는 수업 화면에서 연다. 학생에게 본인의 링크만 전달한다.

## 파일 저장소

교사용 PC에서 CLASSROOM_FILE_DIR를 선택한 폴더 경로로, CLASSROOM_FILE_KEY를 Firebase 비밀과 같은 값으로 설정한 뒤 node 운영/파일저장소.mjs 를 실행한다. 기본 리스너는 127.0.0.1:8190이다. 승인된 HTTPS 역방향 프록시 또는 터널이 이 리스너로 연결되어야 한다. GitHub Pages 주소나 PC의 localhost 주소만으로는 Firebase에서 PC에 접근할 수 없다.

온라인교생쌤 자료는 `CLASSROOM_FILE_DIR/수업자료/학급ID`에 둔다. 장면 JSON과 이미지·영상·PDF·음성을 하위 폴더로 정리할 수 있다. 수업 리모컨에서 PC 폴더 버튼으로 자료를 고른 뒤 장면을 저장한다. 패키지 안의 상대 경로는 해당 JSON 위치를 기준으로 읽는다. 칠판과 학생 기기에서도 PC 서비스의 HTTPS 주소에 접근할 수 있어야 한다.

## 학생 제출용 Google Drive

1. 교사 계정의 Drive에서 학급 전용 비공개 폴더를 만든다. 폴더 URL의 마지막 ID를 복사한다.
2. 교사 계정에서 Apps Script 프로젝트를 만들고 이 디렉터리의 `Drive제출.gs`를 붙여 넣는다. 프로젝트 설정에서 매니페스트를 표시한 후 `drive-appsscript.json`의 내용을 `appsscript.json`으로 저장한다. 연결된 Google Cloud 프로젝트에서 Google Drive API를 활성화한다.
3. 스크립트 속성에 `DRIVE_FOLDER_ID`와 무작위로 생성한 32자 이상의 `CLASSROOM_BRIDGE_KEY`를 등록한다. 편집기에서 `authorizeTeacherDrive`를 실행해 권한을 승인한다. 웹 앱을 교사 본인으로 실행하고 Firebase 함수가 로그인 없이 호출할 수 있게 배포한다. 반환된 `/exec` 주소를 복사한다.
4. Firebase 함수 배포 전에 `firebase functions:secrets:set CLASSROOM_DRIVE_BRIDGES --project PROJECT_ID`를 실행한다. 값은 `{"학급ID":{"url":"웹 앱 /exec 주소","key":"같은 브리지 키"}}` 형식이다. 여러 학급을 운영할 때는 기존 학급 항목을 함께 유지한다. 값을 변경하면 수업 함수를 다시 배포한다.
5. 리모컨에서 **파일 과제 열기** 또는 **실습**을 선택한다. 학생은 본인 링크에서 파일을 선택해 제출한다. 일반 파일은 분할 전송하며 실습 이미지는 PNG·JPEG 2 MiB까지 받는다. 중단된 경우 같은 탭에서 같은 파일로 재시도한다.
6. 교사는 **기록 → 응답·미응답 → 제출물 조회 · 다운로드**를 연다. 브라우저에 폴더 접근 권한이 있는 Google 계정으로 로그인한다. 미리보기가 제한된 형식은 Drive에서 열거나 다운로드한다.

학생 파일 본문은 브라우저에서 Drive로 전송한다. Firebase는 Drive에서 확인한 파일 ID·크기·형식·학생·활동을 기록한다. 교사 PC가 꺼져 있어도 제출할 수 있다. 최초 운영 점검은 학생 기기에서 작은 이미지와 일반 파일을 각각 제출하고 교사 계정으로 다운로드해 원본과 대조한다.

## 기존 실행본과 이행

과거 PC 교실.json·학생 접속 키는 새 운영 학급과 독립적이다. 운영 자료의 일괄 이행에는 실제 학급 ID·명단 매핑, 기존 첨부 파일 참조 확인이 필요하다. 이전 파일을 자동 변경하지 않는다. 학급의 누적 구조화 기록이 압축 후 6 MiB에 도달하면 추가 변경을 중지하고 보관 오류를 반환한다. 장기 운영 전 학급별 자료량과 호출 비용을 검토한다.

## 검증

운영/firebase.test.mjs는 청크 분할 복원, Firebase 교사·학생 링크, 공식 Firestore 에뮬레이터의 실제 트랜잭션, 중복 요청, 수업 파일 왕복, 개인 실습 파일 접근 권한, PC 파일 서비스 중단 후 텍스트 수업 진행을 검사한다. 에뮬레이터를 가상 프로젝트 demo-classroom으로 실행하고 FIRESTORE_EMULATOR_HOST를 지정한 뒤 node --test 운영/firebase.test.mjs 를 실행한다. 운영 프로젝트의 자료·계정과 분리한다.
