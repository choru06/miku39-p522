# MIKU / 39 · Mouse Studio

ASUS TX Gaming Mouse Mini Miku (P522)용 비공식 설정 앱과 DPI 버튼 차단 펌웨어 패치.
Windows와 Linux에서 같은 설정 화면과 로컬 프리셋을 제공한다.

## 설정 앱

```sh
cd miku-control
npm ci
npm start
```

Node.js 22.12 이상이 필요하다. USB 데이터 케이블로 마우스를 연결하면
호환 장치를 검색한다. 장치가 없어도 **미리보기 모드**에서 예시 설정을
편집할 수 있다. **마우스에 적용**은 현재 변경 사항을 장치로 보내고,
**현재 값 저장**은 프리셋을 이 컴퓨터에 저장한다.

유선 USB에서 DPI 단계 및 활성 단계, 폴링률, 지원되는 공통 LED 효과를
읽고 바꿀 수 있다. 2.4GHz 동글은 연결된 마우스를 읽는 용도로 지원한다.
장치가 쓰기를 지원하지 않는 값은 읽기 전용으로 표시한다. 현재 단계가
유효하지 않으면 DPI를 바꾸기 전에 사용할 단계를 선택한다. 편집 시작 시
표시된 프로필과 실제 활성 프로필이 다르면 쓰기를 중단한다.

Linux에서 장치는 보이지만 열 수 없으면 [udev 규칙](miku-control/linux/70-miku-control.rules)을
설치한 뒤 마우스를 다시 연결한다. 앱은 일반 사용자로 실행한다.

```sh
sudo install -m 0644 linux/70-miku-control.rules /etc/udev/rules.d/70-miku-control.rules
sudo udevadm control --reload-rules
```

Windows 패키지는 `npm run package:windows`, Linux 패키지는
`npm run package:linux`로 빌드한다. 출력 경로는 `miku-control/dist/`다.
Windows 유선 실기기에서 읽기와 조명 쓰기·원상복구를 검증했다. DPI와
폴링률 쓰기의 자동 테스트는 모의 HID 장치를 사용한다. Linux 실기기
통신과 2.4GHz 실기기 통신은 아직 검증되지 않았다.

## 커스텀 펌웨어

패치는 물리 DPI 버튼 입력을 디바운스 전에 제거한다. ASUS P522 정품
펌웨어 `1.00.04`의 정확한 해시를 확인한 후 새 파일을 생성한다.
[빌드 및 복구 절차](firmware/README.md)를 참고한다. 설정 앱은 펌웨어를
플래싱하지 않는다.

## 디자인과 이미지

[UI 레퍼런스와 이미지 출처](DESIGN-REFERENCES.md). 사진, 배경, 일러스트는
ASUS의 공식 CDN에서 요청한다. 제품 그래픽이 로드되지 않아도 설정과
로컬 프리셋은 사용할 수 있다. ASUS 또는 Crypton Future Media의 공식 앱이 아니다.
