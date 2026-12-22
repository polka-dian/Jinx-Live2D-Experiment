"use strict";
const messages = {
  "zh-Hans": {
    turn:"转头",tilt:"俯仰",blink:"闭眼",jaw:"张嘴",left:"左眼单眨",right:"右眼单眨",puff:"鼓腮",
    hair:"头发",wire:"网格",zoom:"放大",reset:"全部回正",stage:"拖动画面或用方向键调整头部角度。",display:"模型显示",
    about:"作品说明",close:"关闭",language:"语言",expand:"全屏",shrink:"退出全屏",meshes:"个网格",
    terms:"非商业同人作品，请勿转售或再分发。",loading:"正在载入模型",failed:"模型加载失败，请重试。",retry:"重试",
    local:"请从 data 文件夹同时选择 layout.json 和 rig.bin。",choose:"选择模型文件"
  },
  "zh-Hant": {
    turn:"轉頭",tilt:"俯仰",blink:"閉眼",jaw:"張嘴",left:"左眼單眨",right:"右眼單眨",puff:"鼓腮",
    hair:"頭髮",wire:"網格",zoom:"放大",reset:"全部重設",stage:"拖曳畫面或用方向鍵調整頭部角度。",display:"模型顯示",
    about:"作品說明",close:"關閉",language:"語言",expand:"全螢幕",shrink:"結束全螢幕",meshes:"個網格",
    terms:"非商業同人作品，請勿轉售或再散布。",loading:"正在載入模型",failed:"模型載入失敗，請再試一次。",retry:"重試",
    local:"請從 data 資料夾同時選取 layout.json 和 rig.bin。",choose:"選取模型檔案"
  },
  en: {
    turn:"Turn",tilt:"Tilt",blink:"Blink",jaw:"Mouth",left:"Left wink",right:"Right wink",puff:"Cheek puff",
    hair:"Hair",wire:"Mesh",zoom:"Zoom",reset:"Reset",stage:"Drag or use the arrow keys to turn and tilt the head.",display:"Model display",
    about:"About",close:"Close",language:"Language",expand:"Full screen",shrink:"Exit full screen",meshes:"meshes",
    terms:"Noncommercial fan work. Please do not resell or redistribute.",loading:"Loading model",failed:"Could not load the model. Please try again.",retry:"Retry",
    local:"Select both layout.json and rig.bin from the data folder.",choose:"Choose model files"
  },
  ja: {
    turn:"左右",tilt:"上下",blink:"まばたき",jaw:"口の開き",left:"左目",right:"右目",puff:"頬ふくらみ",
    hair:"髪",wire:"メッシュ",zoom:"拡大",reset:"リセット",stage:"ドラッグか矢印キーで顔の向きを変えられます。",display:"モデル表示",
    about:"作品情報",close:"閉じる",language:"言語",expand:"全画面",shrink:"全画面を終了",meshes:"メッシュ",
    terms:"非営利のファン作品です。転売や再配布はご遠慮ください。",loading:"モデルを読み込み中",failed:"モデルを読み込めませんでした。",retry:"再試行",
    local:"data フォルダの layout.json と rig.bin を同時に選択してください。",choose:"ファイルを選択"
  },
  ko: {
    turn:"좌우",tilt:"상하",blink:"눈 감기",jaw:"입 벌리기",left:"왼쪽 눈",right:"오른쪽 눈",puff:"볼 부풀리기",
    hair:"머리카락",wire:"메시",zoom:"확대",reset:"초기화",stage:"드래그하거나 방향키로 얼굴 방향을 조절하세요.",display:"모델 표시",
    about:"작품 정보",close:"닫기",language:"언어",expand:"전체 화면",shrink:"전체 화면 종료",meshes:"개 메시",
    terms:"비영리 팬 작품입니다. 재판매하거나 재배포하지 마세요.",loading:"모델 불러오는 중",failed:"모델을 불러오지 못했어요.",retry:"다시 시도",
    local:"data 폴더에서 layout.json과 rig.bin을 함께 선택하세요.",choose:"모델 파일 선택"
  }
};
