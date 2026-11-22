<div align="center">

# 灵境 · 山海漫游

**以身体为舟，游历山海**

摄像头全身追踪 · 第一 / 第三人称 · 四季地貌 · 纯本地推理

`MIT License` · 纯前端 · 无需构建 · 无需联网

</div>

![樱花谷](shots/sakura.jpg)

## 这是什么

一个跑在浏览器里的体感开放世界。打开摄像头，身体就是手柄：

原地踏步往前走，高抬腿登石阶，肩膀一歪就转向，伸手去采灵光、点亮石灯。
不开摄像头也能玩 —— 键盘模式、演示模式都给你留好了。

视觉部分用 Google MediaPipe Pose Landmarker（BlazePose 33 点）在**本地**做全身姿态推理，
画面不出设备，模型和 wasm 都随仓库一起走，不依赖任何在线服务。渲染用 Three.js。

## 截图

| | |
|---|---|
| ![镜湖](shots/lake.jpg) | ![夜色](shots/night.jpg) |
| ![石阶](shots/stairs.jpg) | ![第一人称](shots/fp.jpg) |
| ![秋](shots/autumn.jpg) | ![圆满](shots/complete.jpg) |

## 身体即手柄

| 动作 | 触发方式 | 效果 |
|---|---|---|
| 原地踏步 | 左右膝交替抬起 | 前进，步频越快走得越快 |
| 高抬腿 | 单膝大幅抬起 | 登上石阶 / 加速攀爬 |
| 侧身倾斜 | 肩膀左 / 右偏 | 向对应方向转向 |
| 伸手 · 抬手 | 手腕高过肩，或手臂前伸 | 采集灵光、点亮石灯 |
| 下蹲 | 屈膝降低重心 | 缓行细看 |
| 纵跳 | 双脚同时离地 | 跳跃 |
| 双手举顶 | 双手高过头顶并停留 | 第一 / 第三人称切换 |

## 山海目标

- **✦ 灵光 26** — 散落各境，走近或伸手采集
- **❖ 石灯 10** — 伸手点亮，夜里萤火自来
- **⛩ 鸟居 3** — 穿过即得祝福，移速提升
- **▲ 登顶** — 沿四十八级石阶上山，触碰神社金灵

地貌：花甸 · 樱花谷 · 镜湖 · 雪岭 · 流沙丘。时辰可切（清晨 / 正午 / 黄昏 / 夜晚），也能开自动昼夜流转。

## 快速开始

需要 Node.js（仅用于起一个静态服务器，无任何 npm 依赖）。

```bash
node server.mjs
# 浏览器打开 http://localhost:5173
```

Windows 下也可以直接双击 `启动游戏.bat`（会自动起服务并打开浏览器）。

> **为什么不能双击 index.html？**
> 项目用了 ES Module、WebAssembly 和 `fetch` 加载本地模型，浏览器在 `file://` 协议下会拦截这些请求。
> 必须通过 `http://` 或 `https://` 访问。摄像头 API 同样只在 `localhost` 或 HTTPS 下可用。

进入后有三种模式：

1. **📷 开启摄像头 · 体感漫游** — 需要允许摄像头权限，站远一点让全身入镜
2. **⌨ 键盘漫游** — 不想开摄像头就走这个
3. **✨ 演示模式** — 用预置的骨骼动画驱动，看效果用

## 键盘 / 鼠标

| 按键 | 作用 |
|---|---|
| `W` `A` `S` `D` | 前进 / 转向 / 后退 |
| `Shift` | 疾行 |
| `Space` | 跳跃 |
| `F` | 伸手交互 |
| `C` | 切换第一 / 第三人称 |
| `M` | 静音 |
| `P` | 截图（存入 `shots/`） |
| `R` | 返回起点 |
| `Esc` | 暂停 |

鼠标拖动旋转视角，滚轮缩放。手机端左侧摇杆移动，右侧拖动看四周。

## 目录结构

```
.
├── index.html              # 单页外壳：HUD、面板、弹窗全在这
├── css/style.css           # 全部样式（毛玻璃 / 印章 / 光晕）
├── js/
│   ├── main.js             # 主循环：输入、相机、交互、状态机
│   ├── world.js            # 程序化地形、植被、水面、天空、建筑
│   ├── avatar.js           # 角色模型、骨骼动画、第一/第三人称
│   ├── tracking.js         # MediaPipe 封装 + 体感手势判定 + 演示姿态源
│   ├── audio.js            # WebAudio 合成环境音与音效（无音频文件）
│   ├── ui.js               # HUD、小地图、罗盘、提示、设置
│   └── noise.js            # 值噪声与插值工具
├── vendor/
│   ├── three.module.js                    # Three.js r160 (MIT)
│   ├── mediapipe/vision_bundle.mjs + wasm/ # MediaPipe Tasks Vision（本地）
│   └── models/pose_landmarker_full.task    # BlazePose 全身模型
├── server.mjs              # 60 行静态服务器 + 截图落盘接口（/__save）
└── shots/                  # 截图（也用作本文档配图）
```

## 技术要点

- **零构建**：原生 ES Module 直接跑，没有 webpack / vite / npm install
- **纯程序化美术**：地形、树、石头、建筑全部代码生成，仓库里没有一张贴图
- **音频也是合成的**：`audio.js` 用 WebAudio 振荡器 + 噪声拼出风声、水声、铃音
- **离线可用**：模型与 wasm 都在 `vendor/`，断网照样跑
- **降级链路**：摄像头模式 → 键盘模式 → 演示模式，任何一步失败都能继续玩

## 已知限制

- 体感模式需要**全身入镜**，光线太暗或坐得太近识别会飘；建议距离摄像头 2–3 米
- 第一次加载要初始化 wasm + 9MB 模型，约 1–3 秒
- 移动端 Safari 需要 iOS 14.3+ 才支持 WebAssembly SIMD
- 摄像头必须在 `localhost` 或 HTTPS 下才被允许

## 致谢

- [Three.js](https://threejs.org/) r160 — MIT
- [Google MediaPipe](https://github.com/google-ai-edge/mediapipe) Pose Landmarker（BlazePose）— Apache-2.0，模型与 wasm 已随仓库分发

## 许可

[MIT](LICENSE)
