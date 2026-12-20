# chibi-runtime 0.1.0（読み上げに使う部分だけ）

- 出どころ: npm の `chibi-runtime@0.1.0`（作者 sakasegawa / simulacra-inc、https://github.com/simulacra-inc/chibi-runtime ）
- ライセンス: Apache-2.0（同じフォルダの LICENSE）。中身は書きかえていません。
- 入れたもの: js/ の読み上げに要る6ファイルと、dist/tts・dist/yomi の web 版（simd・relaxed）。
- 声のモデル（chibi-tts 約3.1MB・chibi-yomi 約6.8MB・辞書 約0.2MB）はここには入れていません。
  はじめて使うときに Hugging Face から読み込み、ブラウザに保存されます（2回目からは通信なし）。
