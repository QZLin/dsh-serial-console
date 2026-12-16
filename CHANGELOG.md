# CHANGELOG

当前版本为 `0.1.0-rc.6`，仍属候选版，尚不是 `0.1.0` 稳定版。以 DSH `0.2.1-rc.2` 为最低接口基线，`engines.dsh` 与 DSH peer 依赖统一声明 `>=0.2.1-rc.2 <0.3.0-0`，开发与锁文件依赖精确升级到 `0.2.1-rc.3`；这样同一 `0.2` 兼容系列无需逐个 RC 放行，同时在 `0.3.0` 预发布边界前停止。Cordis 保持 `~4.0.5`，并继续包含 `dsh-tools` 所需的 `dsh-working-directory` peer。Typert 校验器工厂、Session/Chat 拆分、`useChat(snapshot => snapshot.legacy)` 与 Markdown 标签接口均已在 `rc.3` 下通过类型和运行时验证；终端查找、检查点和 AI 侧窗功能保持不变。本版同时优化模型侧 token 消耗：`serial_read` 默认排除 TX 回显（可用 `include_tx` 打开）、剥离 ANSI 转义序列并折叠 CR 覆写（可用 `strip_ansi` 关闭），新增 `pattern` 行过滤和 `max_chars` 文本上限；文本截断会同步推进 `startSeq` 并通过 `textTruncated` 明确上报，模型可用 `after_seq` 无缝隙续读，不再静默丢行。`serial_expect` 新增 `context_chars`，命中后可直接返回匹配前后的 RX 上下文，省去一次整窗 `serial_read`。环形缓冲区与 JSONL 审计日志始终保留原始字节，不受这些投影过滤影响。

本候选版已在维护者 Windows 环境使用冻结锁文件通过依赖安装、类型检查、91 项测试、构建，以及 DSH `0.2.1-rc.3` 下的 Host、Typert manifest、7 个模型工具和 waiter 清理兼容性检查；升级前的 `0.2.1-rc.2` 基线也通过了同类检查。修复了 `autoInstallPeers` 与锁文件不一致的问题，明确声明开发测试依赖，保持冻结安装可复现。兼容性检查不打开物理串口，也不代表已覆盖所有板卡、操作系统或范围内后续 DSH 版本。
