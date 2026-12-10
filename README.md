# MapAtlas

MapAtlas 是一个运行在本机回环地址的自有源码映射交接台。它将演练脚本的登记源段拼入可直接阅读的浏览器脚本，同步写出标准 Source Map v3。浏览器在执行脚本时采集演练现场。交接服务将栈坐标映射回源码，再逐段核实手选范围的来源及所需现场证据。

## Windows 本机运行

需要 Node.js 22.14 或更新版本。仓库没有 npm 第三方依赖。用 PowerShell 在本目录运行。

```powershell
npm.cmd ci --offline --no-audit --no-fund
npm.cmd run build
npm.cmd test
npm.cmd start
```

打开 http://127.0.0.1:4177 。默认读取 `dist/current.json` 选中的构建。用 `npm.cmd start -- --port 4188` 更改端口。按 Ctrl+C 停止。

1. 保持默认「东西连测」，先点「检查选区」。两段源文在生成文件同一行相接，但还缺少现场。
2. 点「采集现场」。真实浏览器运行演练并记录三个 Error 栈，其中东区现场落在第二份副本（`east-repeat`）。回到「东西连测」（第一份 `east-copy`）点「签发交接包」会被搁置：另一份副本的现场不能给当前副本放行。
3. 选择「东区重印」后再次签发。该窗口正好圈住第二份东区副本，现场与副本对应，可以领取交接 JSON。选择「跨站边界」时，夹在西区和收尾源码之间的拼装注释没有源位置，页面列出缺口并搁置交接。
4. 选「东区读数」查看两份副本，点击其中一个生成范围。也可在脚本文字框选中内容后采用该选区。同一副本内，现场即使落在选区字符之外，只要属于该副本仍可作为依据；选区同时圈住两份相接副本时，两份副本都必须各自有现场。

## 命令行入口

```powershell
npm.cmd run atlas -- preflight
npm.cmd run atlas -- locate --at 2:1
npm.cmd run atlas -- trace --window transect
npm.cmd run atlas -- trace --from 2:1 --to 2:11 --json
npm.cmd run atlas -- occurrences --region east
npm.cmd run atlas -- check-receipt --receipt PATH_TO_DOWNLOADED_JSON
npm.cmd run atlas -- help build
```

不同的本地交付用 `build --workspace <目录> --out <目录>`，然后用 `serve --out <目录>` 读取。演练目录由 `workspace.json` 和 `originals/` 组成，结构见 `sample/`。本地配方里的自有演练脚本会在浏览器里执行。仅使用自己编写或确认可执行的本仓合成脚本，正文和拼装段使用 LF。浏览器入口为 `globalThis.mapAtlasRun`，现场以 `globalThis.atlasObserve(label, error.stack)` 记录。

行和列在界面与命令行从 1 起算，在 JSON 和 v3 映射里从 0 起算。范围为左闭右开，列按 UTF-16 计算。源码映射锚点提供起点，选区还须逐段满足正文一致、责任区登记及现场证据。同一责任区在生成脚本里可有多份副本：现场按其栈坐标归到具体副本，只对所属副本作证；票据的每条见证与每个摘录都带 `copy` 副本序号，离线复核会逐条核对见证、摘录、责任分派与副本的对应关系。交接票号用于一致性检查，会话记录保存在服务进程内。通过页面下载的 JSON 可以脱离当前浏览器会话复核内容与本地构建的对应关系。

## Chromium 验证

```powershell
npm.cmd run build
npm.cmd run test:browser
```

探针自动寻找本机 Chrome 或 Edge，可用 `$env:MAP_ATLAS_CHROMIUM` 指定绝对路径。它用临时配置运行 headless Chromium，打开回环页面，读取页面报告、脚本与映射的 Resource Timing，实际点击签发和下载并复核票据。可把 JSON 证据写到指定文件，例如先设置 `$env:MAP_ATLAS_EVIDENCE = '..\author\browser-evidence.json'`。
