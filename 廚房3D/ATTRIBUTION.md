# 模型署名與授權

本專案的 3D 模型取自 NVIDIA SimReady Assets 與 projectsim SimReady Assets，授權皆為
[Creative Commons Attribution 4.0 International（CC BY 4.0）](https://creativecommons.org/licenses/by/4.0/)，
全文見 `LICENSE-CC-BY-4.0.txt`。NVIDIA 與 projectsim 未替本專案背書。

共 22 個模型。

## 共通修改（每個模型都有）

- 由 OpenUSD 轉成 GLB（glTF 2.0），座標軸由 Z 軸朝上改為 Y 軸朝上，原點移到底部中心
- 面數較多的模型有減面，頂點資料量化
- 貼圖縮小並轉成 WebP；標記為 DirectX 方向的法線貼圖改成 OpenGL 方向
- 移除碰撞體、質量、摩擦力等物理參數（網頁展示用不到）
- 實際尺寸維持不變，沒有縮放

## 商標提醒

CC BY 4.0 不包含商標權。`appliance_riceCooker_traditional_b01`（紅色電鍋）的造型近似知名品牌的經典款，
鍋蓋鈕上也有圖樣；若要商用，請先確認或移除。

## 物理參數提醒

「合理／異常」是依尺寸與常見材質估計的判斷。標示異常的模型不要直接拿去做模擬或訓練。

## 模型清單

### 木紋餐桌（`table_dark_wood_metal_frame`）

- 分類：桌子
- 作者：projectsim (Kaedim)
- 來源：https://huggingface.co/datasets/projectsim/simready-assets/tree/main/table_dark_wood_metal_frame（版本 `9aaedf35368b`）
- 授權：CC BY 4.0（資料夾內沒有 LICENSE 檔，授權依封裝檔 `com.nvidia.simready.packaging.json` 與資料集頁面標示）
- 原始大小：10.6 MB；轉換後：`models/table_dark_wood_metal_frame.glb`，0.33 MB
- 標示質量：12.7 kg（合理）
- 修改：共通修改；顏色貼圖上限 2048 px；多個零件合併成一個；法線貼圖 G 通道反轉為 OpenGL 方向

### 不鏽鋼料理檯（`table_metal_stainless_a03`）

- 分類：桌子
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/table_metal_stainless_a03（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：18.0 MB；轉換後：`models/table_metal_stainless_a03.glb`，0.38 MB
- 標示質量：258 kg（異常過重）
- 修改：共通修改；顏色貼圖上限 2048 px

### 老木椅（`furniture_chair_wooden_old_a01`）

- 分類：椅子
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/furniture_chair_wooden_old_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：114.5 MB；轉換後：`models/furniture_chair_wooden_old_a01.glb`，1.05 MB
- 標示質量：9.5 kg（略重）
- 修改：共通修改；顏色貼圖上限 2048 px；場景中重複擺放 4 張

### 琺瑯湯鍋（`cookware_pot_enamelOld_a01`）

- 分類：鍋具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/cookware_pot_enamelOld_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：35.2 MB；轉換後：`models/cookware_pot_enamelOld_a01.glb`，1.01 MB
- 標示質量：15.9 kg（異常過重）
- 修改：共通修改；顏色貼圖上限 1024 px

### 單柄鍋（`cookware_saucePan_aged_b01`）

- 分類：鍋具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/cookware_saucePan_aged_b01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：90.0 MB；轉換後：`models/cookware_saucePan_aged_b01.glb`，0.41 MB
- 標示質量：0.5 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 平底鍋（`kitchenware_pan_b01`）

- 分類：鍋具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/kitchenware_pan_b01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：6.2 MB；轉換後：`models/kitchenware_pan_b01.glb`，0.31 MB
- 標示質量：3.5 kg（偏重）
- 修改：共通修改；顏色貼圖上限 1024 px

### 鋁製水壺（`kitchenware_kettle_p01`）

- 分類：鍋具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/kitchenware_kettle_p01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：20.8 MB；轉換後：`models/kitchenware_kettle_p01.glb`，0.65 MB
- 標示質量：0.46 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 雙口瓦斯爐（`appliance_gasStove_table_a01`）

- 分類：家電
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/appliance_gasStove_table_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：126.8 MB；轉換後：`models/appliance_gasStove_table_a01.glb`，0.85 MB
- 標示質量：106 kg（異常過重）
- 修改：共通修改；顏色貼圖上限 1024 px

### 紅色電鍋（`appliance_riceCooker_traditional_b01`）

- 分類：家電
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/appliance_riceCooker_traditional_b01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：45.4 MB；轉換後：`models/appliance_riceCooker_traditional_b01.glb`，0.67 MB
- 標示質量：43 kg（異常過重）
- 修改：共通修改；顏色貼圖上限 1024 px

### 紅邊盤（`dishware_plate_taiwanese_d01`）

- 分類：餐具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/dishware_plate_taiwanese_d01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：33.9 MB；轉換後：`models/dishware_plate_taiwanese_d01.glb`，0.31 MB
- 標示質量：0.15 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 青花飯碗（`dishware_bowl_taiwanese_a01`）

- 分類：餐具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/dishware_bowl_taiwanese_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：18.8 MB；轉換後：`models/dishware_bowl_taiwanese_a01.glb`，0.39 MB
- 標示質量：0.75 kg（異常過重）
- 修改：共通修改；顏色貼圖上限 1024 px

### 山水茶杯（`dishware_mug_taiwanese_a01`）

- 分類：餐具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/dishware_mug_taiwanese_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：20.1 MB；轉換後：`models/dishware_mug_taiwanese_a01.glb`，0.33 MB
- 標示質量：0.15 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 木筷（`dishware_chopsticks_wooden_a01`）

- 分類：餐具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/dishware_chopsticks_wooden_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：21.1 MB；轉換後：`models/dishware_chopsticks_wooden_a01.glb`，0.36 MB
- 標示質量：0.11 kg（異常過重）
- 修改：共通修改；顏色貼圖上限 1024 px

### 木砧板（`utensil_cuttingBoard_wooden_a01`）

- 分類：餐具
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/utensil_cuttingBoard_wooden_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：24.4 MB；轉換後：`models/utensil_cuttingBoard_wooden_a01.glb`，0.51 MB
- 標示質量：1.7 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 蘋果（`food_produce_apple_b01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_produce_apple_b01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：6.2 MB；轉換後：`models/food_produce_apple_b01.glb`，0.08 MB
- 標示質量：0.16 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 香蕉（`food_produce_banana_a01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_produce_banana_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：5.1 MB；轉換後：`models/food_produce_banana_a01.glb`，0.20 MB
- 標示質量：0.24 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 番茄（`food_produce_tomato_a01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_produce_tomato_a01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：5.9 MB；轉換後：`models/food_produce_tomato_a01.glb`，0.20 MB
- 標示質量：0.12 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 紅蘿蔔（`food_produce_carrot_f01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_produce_carrot_f01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：2.9 MB；轉換後：`models/food_produce_carrot_f01.glb`，0.20 MB
- 標示質量：0.47 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 花椰菜（`food_produce_broccoli_b01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_produce_broccoli_b01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：14.8 MB；轉換後：`models/food_produce_broccoli_b01.glb`，0.77 MB
- 標示質量：0.34 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 雞蛋（`food_egg_chicken_b04`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_egg_chicken_b04（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：11.5 MB；轉換後：`models/food_egg_chicken_b04.glb`，0.40 MB
- 標示質量：0.06 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 可頌（`food_prepared_croissant_b01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_prepared_croissant_b01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：7.8 MB；轉換後：`models/food_prepared_croissant_b01.glb`，0.32 MB
- 標示質量：0.09 kg（合理）
- 修改：共通修改；顏色貼圖上限 1024 px

### 牛排（`food_prepared_steak_h01`）

- 分類：食物
- 作者：NVIDIA
- 來源：https://huggingface.co/datasets/nvidia/simready-assets/tree/main/food_prepared_steak_h01（版本 `c87614185fef`）
- 授權：CC BY 4.0（資料夾內 LICENSE 檔已確認）
- 原始大小：5.0 MB；轉換後：`models/food_prepared_steak_h01.glb`，0.39 MB
- 標示質量：0.085 kg（異常過輕）
- 修改：共通修改；顏色貼圖上限 1024 px

## 程式庫

- [three.js](https://threejs.org/) r180，MIT 授權，見 `vendor/three-LICENSE.txt`

房間、窗戶、吊燈、層架、磁磚與地板由程式產生，不是下載的素材。
