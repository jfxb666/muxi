# Qoder CN 安装设计技能说明（交给 Qoder CN 执行）

> 执行者：Qoder CN 里的 Agent。环境：Windows + PowerShell。
> 目标：装 3 个技能（taste-skill / ui-design-brain / impeccable）+ 配 2 个 MCP（shadcn / design-token-bridge）。
> 硬约束：只新增，不修改、不删除、不覆盖已有内容。

---

## 0. 验收标准

1. `%USERPROFILE%\.qoder-cn\skills\` 下存在且仅新增这 3 个目录：`design-taste-frontend`、`ui-design-brain`、`impeccable`，每个目录根都有 `SKILL.md`。
2. 这 3 个目录的**名字必须等于其 SKILL.md 里的 `name` 字段**，一个字符都不能改（Qoder 用目录名做 `/名字` 调用，taste-skill 的钩子也用目录名定位脚本）。
3. `.qoder-cn\skills` 里原有的 `docx-cn`、`remotion-*`、`ui-designer`、`huashu-motion` 保持原样。
4. MCP 两项配置已准备好（IDE 侧需人工点一次确认，见第 4 节）。

只要有一条不满足就停下报告，不要自行改别的目录名来"凑"。

---

## 1. 先检查源是否存在（决定走 A 还是 B）

```powershell
Test-Path -LiteralPath "C:\Users\Administrator\Desktop\MUXI\.claude\skills\impeccable\SKILL.md"
```

- 返回 `True` → 走 **方案 A（本机已有源，秒装、免下载）**。
- 返回 `False` → 走 **方案 B（从 GitHub 拉取）**。

两个方案二选一，不要都做。

---

## 2. 方案 A：本机已有源，用目录联接（推荐）

联接（Junction）不复制文件，指向项目里那一份，后续升级只改一处。

```powershell
$src     = "C:\Users\Administrator\Desktop\MUXI\.claude\skills"
$names   = @("design-taste-frontend","ui-design-brain","impeccable")
$targets = @("$env:USERPROFILE\.qoder-cn\skills", "$env:USERPROFILE\.lingma\skills")

foreach ($t in $targets) {
    New-Item -ItemType Directory -Force -Path $t | Out-Null
    foreach ($n in $names) {
        $link = Join-Path $t $n
        if (Test-Path -LiteralPath $link) { Write-Output "skip $n (已存在)"; continue }
        try {
            New-Item -ItemType Junction -Path $link -Target (Join-Path $src $n) -ErrorAction Stop | Out-Null
            Write-Output "link $n"
        } catch {
            Copy-Item -LiteralPath (Join-Path $src $n) -Destination $link -Recurse -Force
            Write-Output "copy $n (联接失败已降级复制)"
        }
    }
}
```

说明：
- `~\.qoder-cn\skills` 是 Qoder CN 实际加载的用户级技能目录（已核实）。
- `~\.lingma\skills` 是官方帮助文档写的路径，一并覆盖，避免读错目录。
- 目录联接失败（跨卷、权限、安全软件拦截）时自动降级为整目录复制，行为等价。

---

## 3. 方案 B：从 GitHub 拉取

三个来源（版本为本文档写作时的最新）：

| 技能目录名 | 仓库 | 技能在仓库里的路径 |
| --- | --- | --- |
| `design-taste-frontend` | https://github.com/Leonxlnx/taste-skill | `skills/taste-skill/` |
| `ui-design-brain` | https://github.com/carmahhawwari/ui-design-brain | 仓库根目录 |
| `impeccable` | https://github.com/pbakaus/impeccable | `plugin/skills/impeccable/` |

```powershell
$tmp = "$env:TEMP\qoder-skill-src"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:GIT_TERMINAL_PROMPT = 0

git -c core.longpaths=true clone --depth 1 https://github.com/carmahhawwari/ui-design-brain.git "$tmp\ui-design-brain"
git -c core.longpaths=true clone --depth 1 https://github.com/pbakaus/impeccable.git "$tmp\impeccable"
git -c core.longpaths=true clone --depth 1 https://github.com/Leonxlnx/taste-skill.git "$tmp\taste-skill"
```

**taste-skill 的已知问题：** 该仓库约 29 MB（含 420 张实拍图），直连 clone 常报 `RPC failed` / `early EOF`。若上一条命令失败，改用 tar 包，不要反复重试 clone：

```powershell
$u = "https://codeload.github.com/Leonxlnx/taste-skill/tar.gz/refs/heads/main"
curl.exe -L --retry 5 --retry-all-errors --retry-delay 3 -o "$tmp\taste.tar.gz" $u
New-Item -ItemType Directory -Force -Path "$tmp\taste" | Out-Null
tar.exe -xzf "$tmp\taste.tar.gz" -C "$tmp\taste"
# 解压后路径为 $tmp\taste\taste-skill-main\skills\taste-skill
```

落到目标目录（同样对两个目标目录各做一次）：

```powershell
$names   = @("design-taste-frontend","ui-design-brain","impeccable")
$targets = @("$env:USERPROFILE\.qoder-cn\skills", "$env:USERPROFILE\.lingma\skills")
$map = @{
  "design-taste-frontend" = "$tmp\taste\taste-skill-main\skills\taste-skill"
  "ui-design-brain"       = "$tmp\ui-design-brain"
  "impeccable"            = "$tmp\impeccable\plugin\skills\impeccable"
}
foreach ($t in $targets) {
    New-Item -ItemType Directory -Force -Path $t | Out-Null
    foreach ($n in $names) {
        $dst = Join-Path $t $n
        if (Test-Path -LiteralPath $dst) { Write-Output "skip $n"; continue }
        robocopy $map[$n] $dst /E /NFL /NDL /NJH /NJS /XD ".git" | Out-Null
        Write-Output "copy $n"
    }
}
```

> robocopy 的退出码 **0–7 都算成功**（1 = 有文件被复制，这是正常结果），只有 ≥8 才是真失败。不要看到 `1` 就判定安装失败。

---

## 4. MCP：shadcn + Design Token Bridge

两个服务都是 stdio，启动命令已实测握手通过（`serverInfo` 正常返回）。项目根目录 `C:\Users\Administrator\Desktop\MUXI\.mcp.json` 里已有一份同样的配置，可直接复制。

Qoder CN IDE **不支持图形界面添加 MCP**，只能走配置文件。操作路径（需人工点两下，Agent 无法代点）：

1. 打开 MCP Service 页面 → 点右上角 `+` → 选 **Add by configuration**（添加配置）
2. 粘贴下面这段 JSON → 保存
3. 看到服务图标变绿 = 已连接；展开可看工具列表

```json
{
  "mcpServers": {
    "shadcn": {
      "command": "npx",
      "args": ["shadcn@latest", "mcp"]
    },
    "design-token-bridge": {
      "command": "npx",
      "args": ["-y", "design-token-bridge-mcp"]
    }
  }
}
```

版本对照（用于确认装对了）：`shadcn` CLI 4.23.0，`design-token-bridge-mcp` 1.0.2。

---

## 5. 验收（必须实际执行并把输出贴出来）

```powershell
$names = @("design-taste-frontend","ui-design-brain","impeccable")
foreach ($t in @("$env:USERPROFILE\.qoder-cn\skills","$env:USERPROFILE\.lingma\skills")) {
    Write-Output "== $t"
    foreach ($n in $names) {
        $s = Join-Path $t "$n\SKILL.md"
        "{0,-24} SKILL.md={1}" -f $n, (Test-Path -LiteralPath $s)
    }
}
Get-Content -LiteralPath "$env:USERPROFILE\.qoder-cn\skills\impeccable\SKILL.md" -TotalCount 2
Get-Content -LiteralPath "$env:USERPROFILE\.qoder-cn\skills\design-taste-frontend\SKILL.md" -TotalCount 2
```

期望结果：两个目录各 3 行、全部 `SKILL.md=True`；第三次输出含 `name: impeccable`；第四次输出含 `name: design-taste-frontend`。

再核对目录名与 name 一致（不一致就停下）：

```powershell
foreach ($n in @("design-taste-frontend","ui-design-brain","impeccable")) {
    $p = "$env:USERPROFILE\.qoder-cn\skills\$n\SKILL.md"
    $name = (Select-String -LiteralPath $p -Pattern '^name:' -List).Line -replace 'name:\s*','' -replace '"',''
    "{0} -> {1} {2}" -f $n, $name, $(if ($name.Trim() -eq $n) {"OK"} else {"MISMATCH 必须修"})
}
```

---

## 6. 装完要提醒人做的事

1. **重启 Qoder CN**（当前有进程在跑，不重启不会加载新技能）。重启后在对话框输入 `/`，应能看到 `design-taste-frontend`、`ui-design-brain`、`impeccable`。
2. 试一次手动调用 `/impeccable`，确认能正常触发。
3. MCP 那两项按第 4 节在 UI 里点完，确认变绿。

---

## 7. 已知坑（照做，别绕）

- `design-taste-frontend` 的 `SKILL.md` 带一个 Stop 钩子，会按 `${CLAUDE_PROJECT_DIR}/.claude/skills/design-taste-frontend/scripts/gate.mjs` 这类路径找脚本 → **必须整目录拷贝，不能只拷 SKILL.md**，目录也不能改名。
- `impeccable` 自带原生启动器，Windows 下要调 `scripts\impeccable.cmd`，不要去调 `scripts\impeccable`（那是 macOS/Linux 的）。
- `design-taste-frontend` 运行需 Node 22+ 和 Chrome/Edge（本机 node v22.23.2 已满足）；`gate.mjs` / `shoot.mjs` 等脚本没 Node 会失败，别忽略。
- `ui-design-brain` 的正文在 `components.md`（4 个文件：SKILL.md、components.md、README.md、LICENSE.txt），只拷 SKILL.md 等于没装。
- 如果哪一步返回 `SKILL.md=False`，不要伪造结果或自行编一个 SKILL.md 顶上，停下来报错路径。
- 回滚：只删这三个新增目录（联接用 `Remove-Item -LiteralPath <link> -Force`，`-Recurse` 加不加都行，但**绝对不要删源目录** `C:\Users\Administrator\Desktop\MUXI\.claude\skills`）。

---

## 8. 一句话交给 Qoder CN 的开场提示（人可以直接粘）

> 请严格按 `C:\Users\Administrator\Desktop\MUXI\Qoder-CN-设计技能安装说明.md` 执行第 1 至 5 节：先判断走方案 A 还是 B，装技能到 `%USERPROFILE%\.qoder-cn\skills` 和 `%USERPROFILE%\.lingma\skills`，跑完第 5 节验收并把原始输出贴给我；第 4 节的 MCP 只需要给我确认好的 JSON，UI 上的两次点击我自己来。

文档版本：2026-11-14
