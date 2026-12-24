ALTER TABLE items ADD COLUMN kcal REAL;
ALTER TABLE items ADD COLUMN protein_g REAL;
ALTER TABLE items ADD COLUMN carbs_g REAL;
ALTER TABLE items ADD COLUMN fat_g REAL;
UPDATE items SET
  kcal = ROUND(kcal_100g * grams / 100.0, 1),
  protein_g = ROUND(protein_100g * grams / 100.0, 1),
  carbs_g = ROUND(carbs_100g * grams / 100.0, 1),
  fat_g = ROUND(fat_100g * grams / 100.0, 1);

ALTER TABLE foods ADD COLUMN kcal REAL;
ALTER TABLE foods ADD COLUMN protein_g REAL;
ALTER TABLE foods ADD COLUMN carbs_g REAL;
ALTER TABLE foods ADD COLUMN fat_g REAL;
UPDATE foods SET
  kcal = ROUND(kcal_100g * default_grams / 100.0, 1),
  protein_g = ROUND(protein_100g * default_grams / 100.0, 1),
  carbs_g = ROUND(carbs_100g * default_grams / 100.0, 1),
  fat_g = ROUND(fat_100g * default_grams / 100.0, 1);
