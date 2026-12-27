# Streamprint · 定位流式输出中的停顿

[下载离线版](https://github.com/OrchidRLan/streamprint/raw/refs/heads/main/dist/streamprint.zip) · [English](README.md) · [生成时间盘海报](#生成时间盘海报) · [接入自己的项目](#换成自己的数据) · [开发指南](GUIDE.md)

**浏览器有 846 毫秒没更新文字。这段时间里，应用还在收到新内容吗？**

Streamprint 把同一段文字的两个时间点连起来。蓝点表示应用收到文字，橙点表示应用把文字写入页面。沿着线看，就能找出哪些文字已经到了，却还在等待显示。

打开离线版，选 **UI hold**，点击 **Flow** 图中央。下图里，12 个码点还在等页面更新。选择 **Poster → Play 4 s**，就能把这次等待变成一张[四秒动态海报](examples/prints)。

[![UI hold 录制停在第 812 毫秒，12 个码点已到达应用，仍在等待写入页面](examples/loopback/flow.png)](examples/preview.png)

- **看真实模型的输出节奏** · 从 **HTTP pair** 菜单选 **CPU model**。[本地推理实验](#在本机跑一次小模型)把同一条生成流送到两个页面元素。逐块追加写了 256 次，按帧合并只写了 [6 次](examples/stories/frame.svg)。两边最终文字完全相同。
- **定位停顿** · 点右上角的 **Compare clocks**。选中第 13 个码点，切换 **Reader hold** 和 **UI hold**，观察[等待发生在哪个环节](#两端时钟没有同步怎么对照)。
- **做自动检查** · 用[本地示例](#在终端核对)核对时间，设置接收和写入的等待上限，或[生成 GitHub Issue 报告](#给-github-issue-附上测量结果)。

## 试着停在第 812 毫秒

解压后用浏览器打开 **streamprint.html**。如果已经克隆仓库，直接打开 **index.html**。下面的录制都在文件里，断网也能看。

我们用 Chromium、WebKit 和 Firefox 检查了桌面和模拟触屏环境，覆盖了 320 像素宽的竖屏和横屏切换。[兼容性测试](GUIDE.md#check-webkit-and-firefox)没有使用实体手机。手机打开本地 HTML 和保存图片的方式可能因系统而异。

1. 打开 **HTTP pair** 下拉菜单，选 **UI hold**。点击 **Flow** 图中央，选中时间轴后可用方向键逐毫秒微调。到 **812 ms** 时，A 行收到了 24 个文本块，B 行只写入了 12 次。这个例子里，每个收到的块恰好包含一个 Unicode 码点。
2. 看图中的深色曲线。12 个码点还在等同一次页面更新。旁边的 **Oldest wait** 显示，其中最早收到的那个已经等了 372 ms。切到 **Backlog** 能看到等待数量随时间变化。点 **Jump to peak**，在第 1,218 毫秒积压达到 24 个码点。
3. 换到 **Server hold**，再看第 812 毫秒。页面同样停住了，但应用此时只收到了 12 个码点，已经全部写入页面。队列里没有文字可供显示。

两张图下面的 **Longest DOM gap** 单独展示相邻两次写入之间最长的一段停顿。绿色表示有文字等待写入的时段。点击 **Save report** 会暂停回放，[导出适合贴到 GitHub Issue 的报告](#给-github-issue-附上测量结果)。

**只用键盘也可以看。** 用 Tab 选中时间轴，Home 和 End 跳到两端。按回车暂停，并让读屏软件获取当前时刻、两行的块数和等待量。**Save SVG** 导出图，**Save pair** 导出同一次录制的两条时间线。

## 生成时间盘海报

打开离线版，从 **HTTP pair** 菜单选 **UI hold**，点击 **Poster**。选择深色的 **Night** 或浅色的 **Paper**，再点预览里的 **PNG** 下载 1080 × 1350 像素的图片，或点 **SVG** 保存矢量图。浏览器在本地生成图片。两种格式都覆盖整段录制，按 Esc 可以回到刚才的时间点。主工具栏里的 **Save SVG** 仍然导出诊断图表。

点 **Play 4 s** 看线条从接收时刻向内延伸。[播放到一半时](examples/prints#replay-or-regenerate)，外圈已经收到 24 个码点，内圈只写入了 12 个。点 **Stop** 回到完整海报。用 **Replay SVG** 下载动画，普通 **PNG** 和 **SVG** 始终保存完整静态图。如果系统开启了减少动态效果，预览会显示 **Motion off**，仍可下载动画。

海报需要同一段文字的接收和写入时间。默认的 **HTTP pair** 展示两个独立请求，因此看不到 **Poster** 按钮。内置的 **CPU model**、三个浏览器录制、**Run UI demo** 和自己导入的配对记录都能生成海报。可以对比同一条模型输出的[逐块写入 PNG](examples/stories/immediate-paper.png) 和[按帧写入 SVG](examples/stories/frame.svg)。

<p align="center">
  <a href="examples/prints/server.svg"><img width="32%" src="examples/prints/server.svg" alt="服务端暂缓发送，内外圈同时出现大段空白。"/></a>
  <a href="examples/prints/ui.svg"><img width="32%" src="examples/prints/ui.svg" alt="应用暂缓更新，外圈文字仍在到达，曲线汇向内圈的同一个点。"/></a>
  <a href="examples/prints/batches.svg"><img width="32%" src="examples/prints/batches.svg" alt="定期批量更新，83 次接收在内圈汇成七次写入。"/></a>
</p>

从顶部缺口的右侧开始，沿顺时针方向读。外圈的点表示应用收到文字，内圈的橙点表示写入页面。左图里，服务端暂缓发送，两圈同时留白。中图里，文字仍在到达，许多条线弯向同一次写入。右图里，应用分七批写入，留下七组扇形。

最外侧的青色短线把整段时间等分为 288 份，每一份显示该时段内的最大积压量。各图按自身峰值缩放。中心数字是应用内等待时间的 p95。图上最多选取 128 个码点连线，保留等待最久的一个。统计值使用完整记录。

在仓库根目录用 Node.js 22 或以上版本运行以下命令。也可以把输入文件换成 **Save pair** 导出的 JSON。生成的 1080 × 1350 SVG 可在浏览器中直接打开。

```sh
mkdir -p .local
node print.js examples/loopback/ui.json > .local/ui.svg
node print.js examples/ui-batching.json > .local/batches.svg
node print.js examples/loopback/ui.json --paper > .local/ui-paper.svg
node print.js examples/loopback/ui.json --replay > .local/ui-replay.svg
```

加上 `--replay` 可生成[四秒动态海报](examples/prints)，也能搭配 `--paper`。外圈收到文字时开始画线，写入页面时到达内圈。两个时间相同就立即画完整条线。指针走到一半时，**Server hold** 没有任何文字在等，**UI hold** 还有 12 个码点没写入。每张 SVG 只播放一次，刷新即可重播。系统开启减少动态效果时会直接显示完整海报。

## 在终端核对

在仓库根目录用 Node.js 22 或以上版本运行。查看现成录制无需安装依赖。

```sh
node report.js examples/loopback/server.json --at-ms 812
node report.js examples/loopback/ui.json --at-ms 812
```

| 第 812 毫秒 | 已收到的码点 | 已写入的码点 | 正在等待 | 最早到达的待写入文字已等了多久 |
| --- | ---: | ---: | ---: | ---: |
| Server hold | 12 | 12 | 0 | 无 |
| UI hold | 24 | 12 | 12 | 372 ms |

在 **UI hold** 里，第 13 个码点在 440 ms 到达。光标停在 812 ms 时，它已等待 372 ms。直到 1,252 ms，应用才把它和后续文字一起写入页面。它总共等了 812 ms。

`--at-ms` 会算上该毫秒内的全部事件。加上 `--json` 可以从 `at` 字段取出快照。没有积压时，`oldestWaitMs` 为 `null`。如果刚收到文字、还来不及写入，等待时间可以是 0。

### 用两条检查定位问题

下面的 200 ms 仅用于演示。两条命令都会按预期返回退出码 1，失败的检查各不相同。

```sh
node report.js examples/loopback/server.json --max-gap-ms 200 --max-ui-p95-ms 200
node report.js examples/loopback/ui.json --max-gap-ms 200 --max-ui-p95-ms 200
```

| 录制 | 接收最长间隔 | 页面更新最长间隔 | 应用内等待 p95 | 超过阈值的检查 |
| --- | ---: | ---: | ---: | --- |
| Server hold | 848 ms | 848 ms | 0 ms | `--max-gap-ms` |
| UI hold | 35 ms | 846 ms | 747 ms | `--max-ui-p95-ms` |

p95 按码点计算。第二次录制里，至少 95% 的码点在收到后的 747 ms 内写入了页面。即使指定了快照时间，阈值检查仍覆盖整份录制。详见[命令行参数和退出码](GUIDE.md#check-traces-in-ci)。

### 接收端出现空档，服务端也停了吗？

在另一组[四次本机对照实验](examples/stages)里，我们同时记录服务端写入、应用收到文字、页面写入 DOM 三个环节。两次实验的应用内等待 p95 都是 0 ms，但服务端表现明显不同。

| 在哪里暂停 | 服务端写入最长间隔 | 应用接收最长间隔 | DOM 写入最长间隔 |
| --- | ---: | ---: | ---: |
| 服务端暂存 | 850 ms | 851 ms | 851 ms |
| 浏览器延后解析 | 35 ms | 837 ms | 837 ms |

在延后解析的那一组，浏览器在解析 SSE 前把一块数据延后了 800 ms。单看接收时间，很容易误判服务端停了。[对照图](examples/stages/comparison.svg)中的每条时间线从各自的首个事件起算。服务端记录的是写入函数返回的时间，浏览器有独立的时钟，两端时间戳不能直接相减来计算网络延迟。按下方说明安装浏览器依赖后，运行 `node tools/loopback.js --stages` 可复现。

### 两端时钟没有同步，怎么对照？

打开 **Compare clocks**，黄色连线标出同一个码点在三个环节的位置。服务端和浏览器分别从第一批文字开始计时。**Reader hold** 里的第 13 到 36 个码点都在第 1,248 毫秒到达应用。用滑块、方向键或 **−** 和 **+** 逐个查看，能看到接收时间相同，服务端写出时间却不同。

图左侧的 **×** 表示选中位置所在的那一次操作包含多少个码点。停在第 13 个码点，选 **Server hold**，会看到 **Server ×25**，说明服务端一次写出了 25 个码点。切换到 **UI hold**，变成 **DOM ×25**，说明页面把 25 个码点合并写入。选 **Reader hold** 时，24 条增量在同一毫秒内分别到达，每次接收仍然只含一个码点，所以显示 **App ×1**。

![第 13 个码点在服务端的相对写入时间是 410 毫秒，在应用端的相对接收时间是 1,212 毫秒，接收后立刻写入了 DOM](examples/stages/explorer.png)

前四个选项是本地合成流实验。后两个选项展示[同一次 CPU 推理的两种页面更新方式](#同一毫秒到达为什么要多等一帧)。每组都记住自己选中的文字位置，组内切换时刻度保持不变。点 **SVG** 可保存[相对首个码点的延迟变化图](examples/stages/reader-alignment.svg)，按 Esc 回到原来的回放时刻。

**导入自己的录制**时，点 **Open 2 files**，同时选中同一次请求的服务端写入记录（上限 2 MB）和浏览器接收与写入记录（上限 4 MB）。顺序不限，文件只在本机读取。背景最多画出 128 个均匀采样的位置，黄色连线和读数始终对应选中的准确位置。点 **Demos** 可回到刚才的示例。

可以先用[这次 CPU 推理的两份记录](examples/stories/aligned#verify-the-boundary-offline)试一下。同时选中 `server-writes.json` 和 `frame.json`，窗口会定位到第 312 个码点。点一次 **−** 回到第 311 个，应用端的相对接收时间仍是 43 ms，写入页面前的等待却从 18 ms 降到 0 ms。

用 `align.js` 按文字位置对齐同一条回答。两端各自从第一个码点开始计时。即使服务端一次写入多个码点，浏览器逐个接收，也能找到同一位置。

```sh
node align.js examples/stages/reader-writes.json examples/stages/reader.json --point 13
node align.js examples/stages/ui-writes.json examples/stages/ui.json --point 13
```

在[浏览器延后解析](examples/stages/reader-alignment.svg)时，服务端从第 1 个码点写到第 13 个用了 410 ms，应用从收到第 1 个到收到第 13 个用了 1,212 ms。两者相差 **+802 ms**，而收到后写入 DOM 的等待仅为 0 ms。在[页面暂存文字](examples/stages/ui-alignment.svg)时，两端相差只有 +1 ms，文字却在应用里等了 **814 ms**。

`Receipt shift` 表示相对首个码点的延迟变化，负值表示应用端用时更短。它不包含首次接收前的延迟，毫秒取整和时钟速率差异也会影响结果。请使用同一请求、内容和顺序都一致的录制，码点总数相同无法证明内容一致。[参数和文件格式](examples/stages#align-your-own-recordings)

### 到最后已经追上了，CI 还能发现中途的停顿吗？

下面的命令只展示第 48 个码点的详情，但两个阈值都会检查整段记录。

```sh
node align.js examples/stages/reader-writes.json examples/stages/reader.json \
  --point 48 --max-abs-shift-ms 200 --max-ui-wait-ms 200
```

最后两端只差 −1 ms，检查仍以退出码 1 报告第 13 个码点的 **+802 ms**。把两个文件名中的 `reader` 都改成 `ui`，超限的就变成第 13 个码点写入 DOM 前的 **814 ms** 等待。改成 `server` 时两项均通过，因为两端一起停了。要同时发现这类停顿，可再运行 `node report.js examples/stages/server.json --max-gap-ms 200` 检查接收间隔。

`--max-abs-shift-ms` 检查相对首个码点的时间差的绝对值，正负两个方向都算。等于阈值时通过。加 `--json` 可读取每项检查的峰值和首次达到峰值的位置。缺少 DOM 记录却要求检查页面等待时间时，退出码为 2。[对照表和参数说明](examples/stages#check-both-stages-in-ci)

### 第一批文字等了多久才写入页面？

两次写入之间的间隔无法反映首次写入前的等待。用[这份浏览器录制](examples/ui-batching.json)试一下。

```sh
node report.js examples/ui-batching.json --at-ms 200 --max-first-ms 200 --max-first-commit-ms 200
```

应用在 30 ms 时收到第一批文字，接收检查通过。到 200 ms 时，已有 6 个码点在等，最早的等了 170 ms。应用直到 384 ms 才首次写入 DOM，因此第二项检查超限。

把录制导入任意一行，在 **First DOM write** 下查看从开始录制到接收文字的 30 ms（蓝色），以及文字在应用中等待的 354 ms（橙色）。JSON 的 `firstWrite` 里分别用 `receiptMs`、`waitMs` 表示这两段时间，总和为 `commitMs`。浏览器实际绘制文字的时间可能更晚。

### 先试算阈值会触发多少次

在 [1,000 轮本机 HTTP 对照](examples/soak)中，每轮同时发起两个请求。第一条流每隔 24 ms 安排一次发送，第二条故意暂存 42 个块。若把最长接收间隔的上限定为 50 ms，第一条有 2 轮超限，第二条有 1,000 轮超限。即便最慢的那次间隔达到 87 ms，第一条流仍然收齐了全部 120 个块。

[逐轮分布图](examples/soak/gaps.svg)的两行使用不同纵轴。斜线标出两次采样间断，分别约为 315 秒和 626 秒。发送策略和协议都不同，仅凭这组结果无法判断哪种协议更快。

用保存的数字离线试算其他门槛。这里统计每条请求的最长间隔，试算超限不会让命令失败。

```sh
node tools/soak.js examples/soak/pairs.ndjson --try-gap-ms 50
node tools/soak.js examples/soak/pairs.ndjson --try-gap-ms 200
```

### 给 GitHub Issue 附上测量结果

两次停顿都接近 850 ms，期间应用收到了多少文字？在 **Server hold** 里，应用直到页面恢复写入的那一毫秒才收到 25 个码点。在 **UI hold** 里，应用在两次写入之间收到了 24 个码点，恢复写入时又收到 1 个。队列在这段 846 ms 的间隔里有 812 ms 处于非空状态。

在离线版中打开配对录制，选好时间后，点击 DOM 图下的 **Save report**。下载的 `streamprint-report.md` 包含整段统计、按钮旁标出的时刻快照和复现命令。需要原始时间线时，另点 **Save pair**。CPU 实验中，**Per delta** 的最后一次写入在 92 ms。继续拖到共用时间轴的终点 97 ms，报告仍取 92 ms 的最终状态，光标位置保持不变。

终端加上 `--markdown --at-ms N` 会得到同样的报告。还可以加上阈值，生成[这份带检查结果的示例](examples/loopback/ui-report.md)。第二项检查会按预期失败，写完文件后退出码为 1。

```sh
mkdir -p .local
node report.js examples/loopback/ui.json --markdown --at-ms 812 --max-gap-ms 200 --max-ui-p95-ms 200 > .local/issue.md
```

配对录制的 JSON 报告也会在 `domGap` 中给出最长写入间隔，遇到并列取最早的一段。起点积压量计入该毫秒内的全部事件，终点收到的文字单列，因为无法判断同一毫秒内的先后顺序。没有正长度间隔时，`domGap` 为 `null`。

报告省略了原文件名、事件数组和自定义字段。时间和长度仍可能暴露使用规律，分享前请检查。复现命令中的 `trace.json` 是占位文件名，复现者需要另行取得同一份录制。

## 在本机跑一次小模型

[这次实验](examples/stories)使用公开的 [stories260K 模型](https://huggingface.co/karpathy/tinyllamas/tree/0bd21da7698eaf29a0d7de3992de8a46ef624add/stories260K)，直接在 CPU 上逐步生成文字。应用收到同一个文本块时，两条记录共用一个接收时间。第一条立即写入 DOM，第二条等到浏览器下一次动画帧回调再一起写入。

离线版内置了这次实验的时间和长度数据，不含模型权重或生成的文字。选择 **CPU model** 后，时间轴停在第 50 毫秒。**Per frame** 已收到 358 个码点，写入了 332 个，还有 26 个在等。切到 **Per delta**，同一时刻已经全部写入。两条记录共用一条 97 毫秒的时间轴，切换时保留当前位置。点 **Resume** 默认以 0.05 倍速回放，**Speed** 只改变播放速度，图表仍显示实测时间。

在命令行也能核对这一刻。

```sh
node report.js examples/stories/immediate.json --at-ms 50
node report.js examples/stories/frame.json --at-ms 50
```

要重新实测，在仓库根目录运行下面四条命令。前三条需要联网安装浏览器工具并下载合计约 1.06 MB 的模型权重和词表。最后一条只在本机运行，无需密钥或付费推理服务。

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/stories/get-model.js
node tools/stories/run.js
```

实验会核对两边最终文字与模型作者的参考输出，只把时间、长度和海报存入 `.local/stories/run-*`。本次按帧合并的等待时间 p95 为 15 ms。两种写法共享浏览器主线程，减少写入次数不一定意味着 CPU 耗时按比例减少。帧率和机器负载也会影响结果。

### 同一毫秒到达，为什么要多等一帧？

在[另一次带服务端记录的推理](examples/stories/aligned)里，第 311 和 312 个码点都在第 45 毫秒到达。按帧合并时，第三次写入刚好写到第 311 个码点。第 312 个要等到第 63 毫秒，才随下一批写入。逐块追加时，这两个码点都在第 45 毫秒写入了 DOM。

打开 **Compare clocks**，选择 **CPU frame**。第 312 个码点在应用里等了 18 ms，随 87 个码点组成的一批写入。点一次 **−** 回到第 311 个，等待变为 0 ms，标签从 **DOM ×87** 变成 **DOM ×100**。回到 312 再切换到 **CPU delta**，应用收到两个码点就直接追加，三行都显示 **×2**。图里的应用时间从首次收到文字的第 2 毫秒开始计算，所以两处都是 43 ms。

![第 312 个码点到达后等待了 18 毫秒。黄色连线从应用端弯向下一次 DOM 写入。](examples/stories/aligned/explorer.png)

```sh
node align.js examples/stories/aligned/server-writes.json examples/stories/aligned/frame.json --point 311
node align.js examples/stories/aligned/server-writes.json examples/stories/aligned/frame.json --point 312
```

单次推理现在会额外生成 `server-writes.json`。连续多轮时，`server-writes.ndjson` 每行记录一轮服务端写入，对应 `trials.ndjson` 中同一轮的两行浏览器记录。请使用同一个目录里的文件做对照。

### 文字到得更快，为什么排队的反而更多？

另一次实验连续跑了 12 轮，保留了包括首轮在内的[全部记录](examples/stories/trials.ndjson)。第 1 轮和第 5 轮的按帧写入等待时间 p95 都是 15 毫秒。第 1 轮到第 93 毫秒才收完，最多积压 116 个码点。第 5 轮在第 61 毫秒就收完了，最多却积压了 198 个码点。在两帧之间收到的文字越多，下次写入之前就可能积压得越多。

在离线版选择 **CPU trials**，时间轴会停在第 14 毫秒。第 **01** 轮刚把收到的 118 个码点全部写入。点第 **05** 轮，此时已收到 198 个码点，第一次写入要再等 1 毫秒。切到 **Per delta**，就能看到同一轮立即追加的结果。[小图](examples/stories/explorer.png)始终展示按帧写入的队列，下方大图跟随所选策略。12 轮共用 98 毫秒时间轴。选中小图后，可用方向键切换轮次。

![12 轮实测共用相同的时间轴和高度比例，绿色表示排队的码点数，蓝色三角标记最后一次接收，橙点标记页面写入](examples/stories/trials.svg)

每轮的逐块写入都执行了 256 次，按帧合并只需 4 到 6 次，后者每轮的 p95 在 14 到 16 毫秒之间。12 轮共用 Node 和 Chromium 进程，每轮新建页面、解码缓存和本地服务。运行时预热和系统调度都可能影响速度，凭这组数据还不能确定哪一项起了作用。

只需 Node.js 22 或更高版本就能重新计算统计量。安装上面的本地模型和浏览器后，也可以自己再跑一组。

```sh
node tools/stories/summary.js examples/stories/trials.ndjson
node tools/stories/run.js --repeat 12
```

## 换成自己的数据

- **只有浏览器时**，点 **Run UI demo**，当前标签页会逐个接收合成文字，每 12 个码点批量写入一次。保持标签页可见，观察这台设备上的实际计时。
- **已有两份独立请求的记录时**，分别用 **Import A** 和 **Import B** 载入，比较首次到达和最长停顿。两次独立请求无法计算同一段文字在应用里的等待时间。
- **测自己的前端**时，参考[记录器示例](GUIDE.md#instrument-an-app)，在应用收到文字时调用 `receive`，在实际追加到 DOM 后调用 `commit`。把 `finish()` 的结果保存为 JSON，再用任一导入按钮载入。配对依赖文字顺序，请在 Markdown 重写、替换或删减之前记录。
- **测自己的 Node.js 服务端**时，每次请求创建一个 [`createWriteRecorder()`](GUIDE.md#record-server-writes)。在 `res.write` 返回后、等待 `drain` 之前调用 `mark(visibleText)`。只传本次写出的可见文字。若一次写出多段，先拼接，再标记一次。格式、时钟或长度异常时，`mark` 返回 false，录制失效，响应仍可继续。只在流正常结束后调用 `finish()`，捕获录制错误，成功时把返回值保存为 JSON。
- **测模型接口**时，[HTTP 探针](GUIDE.md#capture-your-own-http-stream)支持 Ollama chat 和 generate、Chat Completions、OpenAI Responses 和 Anthropic Messages。远程服务会收到请求内容，可能产生费用。使用可信的服务地址，并先确认数据保留规则。

如果本机已经启动 Ollama，可以把下面的模型名换成已安装的模型。命令成功后，在离线版用 **Import A** 打开录制。再次采集时换一个新文件名，用 **Import B** 打开第二份。

```sh
mkdir -p .local
node probe.js http://127.0.0.1:11434/api/chat llama3.2 --out .local/a.json
```

用 `--out` 保存时，如果目标文件、目录或符号链接已经存在，探针会在发出请求前停止。即使两个请求同时开始，也只有一个能写入同名文件。响应被截断时不会留下空录制。保存需要支持硬链接的可写目录，省略 `--out` 可把 JSON 送到标准输出。用 `>` 重定向时，终端可能在探针启动前就清空原文件。

配置密钥时还需分别设定受信任的目标源。Bearer 密钥用 `STREAMPRINT_ORIGIN`，Messages 密钥用 `STREAMPRINT_MESSAGES_ORIGIN`，例如 `https://gateway.example`。填写准确的 HTTPS 源和非默认端口，不含路径和末尾斜杠。目标不匹配时请求会在发出前停止。

对于以 `/v1/messages` 或 `/v1/messages/` 结尾的路径，探针使用单独的 `STREAMPRINT_MESSAGES_KEY` 作为 `x-api-key`，请求上限为 1,024 个输出 token。其他远程路径使用 `STREAMPRINT_KEY`。两种密钥都不会发给 `localhost`、`127.0.0.1` 或 `[::1]`。

**看到结束标记时，回答也可能已被截断。** 即使最后一条事件是 `[DONE]` 或 `done: true`，只要 [Chat Completions](https://developers.openai.com/api/docs/guides/streaming-responses#chat-completions) 的第 0 个选项或 [Ollama](https://github.com/ollama/ollama/blob/main/llm/server.go#L250-L267) 明确报告 `length`，探针都会以退出码 1 结束，标准输出为空。Chat Completions 返回 `content_filter` 也会失败。请先确认探针运行成功，再导入 JSON。可用 `node tools/check-http.js` 在本机核验这些情况。

部分兼容服务只发送文字增量和 `[DONE]`，既没有声明 `chat.completion.chunk`，也没有给出 `finish_reason` 字段。探针接受这种简化格式，但无法核实停止原因。详见[各协议的结束条件](GUIDE.md#reader-behavior)。

**增量里少了一段文字，结束事件还能正常到达吗？** 可以。例如 [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/streaming-events) 只传来了 `a`，最终快照却是 `a🍵`。探针会拒绝这次录制，因为无法知道第二个码点何时到达。有完整的 `output_index` 和 `content_index` 时，探针按段核对码点数。缺少索引时，仍可用带类型的最终输出核对总数。省略快照会限制核对范围，等长替换也无法靠长度识别。

### 在本地复现实验

下面的命令需要联网安装开发依赖。实验用本机回环地址传输合成内容，不需要模型密钥。

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
node tools/loopback.js
```

要走真实的 Vercel AI SDK 串流代码，在上面的准备工作完成后再运行以下命令。模型使用本地模拟数据，SDK 负责把事件转换成 UI 消息流，Chromium 负责接收、写入并校验最终文字。

```sh
npm ci --prefix tools/ai-sdk --ignore-scripts
node tools/loopback.js --ai-sdk
```

即使看到 `[DONE]`，也要检查 [UI 消息流](https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol)的 `finish` 事件。`"finishReason":"length"` 表示输出已截断。如果中转服务直接传入 `"finishReason":{"unified":"length"}`，字段格式也不符合界面协议。两种情况都会让录制失败。若省略停止原因或返回 `other`，读取器会接受已正常结束的流，但无法核实停止原因。

**同一毫秒收到 25 条文字，服务端写了几次？** 运行 `node tools/loopback.js --ai-sdk --stages`，用真实 SDK 序列化合成数据，记录服务端写入、应用接收和 DOM 写入。在[两次独立实验](examples/stages/ai-sdk)里，第 13 到 37 个码点恰好都在浏览器计时的第 1,259 毫秒被接收。左图的服务端只写了一次，右图的服务端写了 25 次。单看接收时间无法还原写入次数。横向表示文字顺序，连线长度不代表网络耗时。

![两次录制都在同一毫秒内触发了 25 次应用接收回调。左边对应一次服务端写入，右边对应 25 次。](examples/stages/ai-sdk/burst.svg)

装好 SDK 后，运行 `node tools/ai-sdk/check-finish.js`。脚本先核对服务端只记录可见文字。模拟模型再返回两次相同的文字，一次正常停止，一次报告达到 token 上限。两次都以 `[DONE]` 结束，只有第一次会生成录制。接着，脚本用 SDK 自带的校验器和串流代码核对 [15 种情况](tools/ai-sdk/check-finish.js)。其中 4 种可生成录制，4 种表示输出未完成，7 种字段格式有误。此项检查无需浏览器，也包含在 `--ai-sdk --check` 中。

要检查 [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) 事件流，运行 `node tools/loopback.js --messages --stages`。本地服务先发送模拟的思考块、签名和心跳，这些事件都不计入服务端的可见文字记录。在 **Server hold** 里，有一次写入包含 25 条 `text_delta`，因此服务端只写了 24 次，浏览器仍收到 48 条文字增量。另可运行 `node tools/check-http.js`，确认达到 token 上限的截断响应不会生成有效录制。两项检查都不连接外部模型接口。

运行 `node tools/loopback.js --help` 查看选项。实验会打印协议、对照组数和保存方式。选项拼错、重复或相互冲突时，命令会在启动服务前以退出码 2 停止。

要检查 [Responses 的重复快照](GUIDE.md#check-openai-responses-snapshots)，运行 `node tools/loopback.js --responses --stages`。本机服务依次发送 48 个合成码点，随后在四种结束事件里重复整段文字。Chromium 会检查页面最终只写入这 48 个码点。另可运行 `node tools/check-http.js`，确认遗漏增量或最终长度冲突时不会留下录制文件。

打开命令打印的目录，查看 `comparison.svg`，或把 JSON 导入离线查看器。带 `--stages` 的实验可在 **Compare clocks** 里同时选中同一组的两份文件，例如 `reader-writes.json` 和 `reader.json`。每次实测的时间会随机器负载变化。

## 这些数据能说明什么

灵感来自一条[已解决的 Vercel AI SDK 问题](https://github.com/vercel/ai/issues/10926)。网络上已经有内容陆续到达，用户却看到文字一次出现。这里用受控实验重现两种相似的停顿，帮助选择下一步排查的位置。

- **接收端出现空档**时，可以继续检查服务端、代理缓冲、网络和客户端解析。单凭接收时间无法确定是哪一层造成了延迟。
- **接收平稳、页面更新中断**时，先检查应用里的排队、批处理和渲染调度。计时截止于 DOM 写入，屏幕真正显示像素还需要后续绘制。
- **块数、码点数和模型 token 数不同**。一个文本块可以包含多个码点。图上超过 128 个码点时，Flow 最多画 128 条代表性连线，统计量和积压曲线仍使用完整录制。

查看器在本地处理文件。探针生成的记录只含格式版本、时间和文本长度。配对记录另外标明两条轨道。分享 JSON 或图片前仍应检查，时间和长度也可能暴露使用模式。
