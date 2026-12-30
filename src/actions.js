/* 押したとき・選んだときの操作を1つの表に集める */
const GUARDED = { impRun: '名簿の取り込み', impLater: '名簿の取り込み', stDel: '生徒の削除', classDel: 'クラスの削除', itemDel: '評価項目の削除', itemCopy: '項目を写す操作', scRun: '採点結果の取り込み', vpDel: '観点の削除', exRange: 'まとめて「免」にする操作', resetPoints: '基準点を自動に戻す操作', trialApply: '基準の変更', lsDel: '授業の日の削除', atRange: 'まとめて出欠を入れる操作', mgRun: 'ファイルをまとめる操作' };

/* 入力欄(data-act)が変わったとき。'view' を返したら画面だけ描き直し、データの変更として残さない */
const changeActions = {
  ...settingsChanges,
  ...rosterChanges,
  ...exchangeChanges,
  ...importChanges,
  ...scoreChanges,
  ...scoreImportChanges,
  ...checkChanges,
  ...transferChanges,
  ...attendChanges,
  ...reportChanges,
  ...mergeChanges
};
/* ボタン(data-act)を押したとき。false を返したら描き直さない */
const clickActions = {
  ...settingsClicks,
  ...rosterClicks,
  ...importClicks,
  ...scoreClicks,
  ...scoreImportClicks,
  ...transferClicks,
  ...dataClicks,
  ...nowClicks,
  ...titleClicks,
  ...attendClicks,
  ...reportClicks,
  ...mergeClicks,
  ...helpClicks
};
