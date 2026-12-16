# CHANGELOG

主线已迁移至 DeepSeek Harness `0.3.0-rc.1`，插件版本基于该迁移状态。串口读取投影功能沿用此前 DSH `0.2.1-rc.3` 开发基线，并在合并时保留 DSH 0.3 主线依赖与锁文件。`serial_read` 默认排除 TX 回显（可用 `include_tx` 打开）、剥离 ANSI 转义序列并折叠 CR 覆写（可用 `strip_ansi` 关闭），支持 `pattern` 行过滤与 `max_chars` 文本上限；截断会同步推进 `startSeq` 并通过 `textTruncated` 明确上报，模型可用 `after_seq` 续读。`serial_expect` 新增 `context_chars`，按需返回匹配前后的 RX 上下文。环形缓冲区与 JSONL 审计日志始终保留原始字节，这些投影过滤不会改变原始记录。

串口读取投影已有单元测试覆盖；合并到 DSH `0.3.0-rc.1` 后的类型、完整测试及运行时兼容验证结果以本次合并记录为准。运行时兼容检查不打开物理串口，也不代表已覆盖所有板卡、操作系统或后续 DSH 版本。
