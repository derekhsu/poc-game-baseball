// 本壘周圍地面的尺寸（公尺，世界座標；純資料，不引用任何檔案）。BaseballField 畫圖時取用。

export const PLATE = { width: 0.43, depth: 0.22, z: 0.1 };

const BOX = { width: 1.22, length: 1.83, gap: 0.15 }; // gap 為內側邊到本壘板的距離

/** 打擊區白線的寬度 */
export const BOX_LINE = 0.07;

/** 左右兩個打擊區的外緣 */
export const BATTER_BOXES = [-1, 1].map((side) => {
  const inner = side * (PLATE.width / 2 + BOX.gap);
  const outer = inner + side * BOX.width;
  return {
    minX: Math.min(inner, outer),
    maxX: Math.max(inner, outer),
    minZ: PLATE.z - BOX.length / 2,
    maxZ: PLATE.z + BOX.length / 2,
  };
});

/**
 * 本壘周圍的圓形土地與地面高度。土面貼著球員的腳底（y = 0）下方，打擊區的白線在土面上。
 * 界外線（Outfield，y = -0.08）比土面低，壓在這塊土上的部分自然被蓋住，看起來從土的邊緣開始。
 * 不可為了讓它露出來而抬高：投手鏡頭角度很低，抬高的線看得出浮空，分段抬高則會看起來斷掉。
 */
export const DIRT = { radius: 2.3, y: -0.012, lineY: -0.004 };
