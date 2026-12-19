// 文化祭で流すセットの設定。games/ フォルダからの場所を、遊ぶ順番に並べる。
// （ファイルを直接開いても読めるように JSON ではなく JS にしている）
GG_FESTIVAL({
  title: "Gaming Gathering 2027",
  sets: [
    {
      name: "おためしセット",
      games: ["samples/apple-catch", "samples/meteor-dodge", "samples/balloon-pop"],
    },
  ],
});
