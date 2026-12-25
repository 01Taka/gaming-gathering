# 素材ライブラリ

作品で使える素材は、ここにある **CC0** の素材だけです（設計と理由: [docs/plans/asset-library.md](../docs/plans/asset-library.md)）。

## 素材の足し方（開発側）

1. 元のページで、その素材が **CC0** であることを確かめる（おすすめのサイトは [sites.json](./sites.json)）。
2. ファイルは元のサイトから取ってきて、ジャンルのフォルダに英語の名前で置く。

   | フォルダ | ジャンル | 拡張子                 |
   | -------- | -------- | ---------------------- |
   | `se/`    | 効果音   | mp3 / ogg / wav / m4a  |
   | `bgm/`   | BGM      | mp3 / ogg / wav / m4a  |
   | `icon/`  | アイコン | png / jpg / gif / webp |
   | `bg/`    | 背景     | png / jpg / gif / webp |

3. `catalog.json` の `assets` に1件足す。

   ```json
   {
     "id": "se-coin",
     "name": "コイン",
     "genre": "se",
     "group": "アクション・シューティング",
     "kind": "sound",
     "file": "se/rpg/coin.ogg",
     "tags": ["アイテム", "取る"],
     "source": "https://opengameart.org/content/...",
     "author": "作者の名前",
     "license": "CC0"
   }
   ```

   - `id`: `<ジャンル>-<英小文字>`。`<ジャンル>-mine-〇〇` は部員のオリジナル素材の ID なので使えない。一度公開したら変えない（作品のコードが使っているため）。
   - `kind`: 効果音・BGM は `sound`、アイコン・背景は `image`。
   - `source`: 元のページの URL。部員の自作ならメンバーID。
   - `group`: 小ジャンル（例 `UI・システム`）。素材エディタで、ジャンルの中をこの単位で分けて表示する。使える名前と並び順は `catalog.json` の `groups`（`{ "se": ["UI・システム", …] }`）に書く。書かなければ「その他」。
   - 「はじめから使える素材」（`builtin`）はなくなった。素材は「素材に関する依頼」で全部 AI に送り、AI が名前を見て選ぶ。

4. `npm test` で `catalog.json` のチェックが通ることを確かめて、PR を出す。

## ビルドでの使われ方

作品の `game.js` の中の文字列に出てくるライブラリの素材ID（`"se-coin"` など）を見つけて、そのファイルだけを作品の `assets.js` に入れます。作品の `assets/` に置く必要はありません。

## 名前と置き場所の決まり

- `name` は元のファイル名（英語）を日本語に訳しただけのものにする。用途の推測は書かない。番号違いがあるときは末尾に番号を付ける（例 `impactGlass_heavy_002` → `衝撃（ガラス・強） 2`）。
- `tags` には元のファイル名を入れる。検索で英語名でも見つかる。
- ファイルは配布元のパックごとのフォルダに元の名前のまま置く（例 `se/impact/impactGlass_heavy_002.ogg`）。`group` もパック名から決める。
- BGM は、音の大きさを −18 LUFS にそろえ、ogg（約96kbps）に変えてから置く。元のファイルは曲によって音の大きさが違い、作品の容量も大きくなるため。
- ID は `se-<パック>-<ファイル名を小文字とハイフンにしたもの>`（例 `se-impact-impact-glass-heavy-2`）。
