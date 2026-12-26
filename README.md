# PawPop 3D《毛孩泡泡大冒險》

Cute 2.5D/3D animal bubble shooter built with **Three.js**, **Blender 5.3**, **TypeScript**, **Vite**, and **Web Audio API**.

## 🎮 即時試玩 / Live Demo

**[https://applegreentea2023.github.io/pawpop-3d/](https://applegreentea2023.github.io/pawpop-3d/)**

100% 純靜態前端網頁遊戲，免安裝、免伺服器，電腦與手機瀏覽器都可以直接玩！

## 🐾 6 大關卡與小動物主角

| 關卡 | 主角 | 必殺技 |
| :--- | :--- | :--- |
| 第 1 關 | 橘貓「波波」 | 🐾 肉球大爆炸 |
| 第 2 關 | 柴柴「阿旺」 | 🦴 黃金骨頭雷射 |
| 第 3 關 | 兔仔「雪球」 | 🌈 彩虹雙重魔法彈 |
| 第 4 關 | 熊貓「竹竹」 | 🎋 竹葉震地波 |
| 第 5 關 | 企鵝「冰冰」 | ❄️ 極光冰晶風暴 |
| 第 6 關 | 翡翠蛇蛇「小青」 | 🐍 翡翠靈蛇衝擊 |

## ✨ 遊戲特色

- **Blender 5.3 骨骼綁定 3D 角色**：6 隻毛絨風小動物各備 **17 組 30fps NLA 動畫**（`idle`、`wave`、`wink`、`think`、`yawn`、`dance`、`focus`、`shock`、`happy`、`cheer`、`shoot`、`swap`、`warn`、`panic`、`cast`、`sad`、`look`），並加入 **3D 動態眉毛** 與 **圓形「O」咀**。
- **互動彩蛋**：遊戲途中直接點擊舞台上的小動物可以「摸摸頭」，逗牠做出隨機可愛反應與飛心心，不會浪費泡泡！
- **高畫質 3D 特效**：WebGL2 4x MSAA + `HalfFloatType` HDR `EffectComposer` + 選擇性 Bloom + 虹彩珠光物理泡泡 + 天花板降落「震啊震啊」警告特效。
- **純 Web Audio API 實時合成音樂與音效**：6 關專屬主題 BGM 及全套音效，零額外 MP3 檔案負擔。
- **特殊泡泡**：炸彈泡、彩虹泡、閃電泡、冰凍層與連擊倍率。

## 🕹️ 操作方法

- **滑鼠移動 / 手指拖拉**：瞄準發射方向
- **左鍵點擊 / 放開觸控**：發射泡泡
- **右鍵 / 空白鍵 / 點擊右側預備底座**：交換手頭泡泡
- **`Q` / `E` / 點擊技能掣**：發動動物必殺技
- **`M`**：靜音 / 取消靜音
- **`B`**：開關背景音樂
- **`R`**：重玩當前關卡
- **直接點擊小動物**：摸摸頭互動彩蛋！

## 🛠️ 技術棧

- **Frontend / Build**: TypeScript 5.7, Vite 6, HTML5 / CSS3 (`<dialog>`, `100dvh`)
- **3D Rendering**: Three.js (`^0.172.0`), GLTFLoader, SkeletonUtils, AnimationMixer, UnrealBloomPass, RoomEnvironment
- **3D Character Pipeline**: Blender 5.3 Python (`bpy` / `bmesh`) → `.glb` ([`scripts/build_animals.py`](./scripts/build_animals.py))
- **Audio**: Web Audio API real-time synthesis
- **Testing & CI/CD**: Vitest + GitHub Actions → GitHub Pages

## 🚀 本地開發

```bash
npm install
npm run dev      # 啟動開發伺服器 (http://127.0.0.1:5173)
npm test         # 執行單元測試 (Vitest)
npm run build    # TypeScript 檢查與生產環境打包 (./dist)
```

*(註：如要重新生成 3D `.glb` 角色，需要安裝 Blender 5.3 並執行 `blender --background --python scripts/build_animals.py`。)*
