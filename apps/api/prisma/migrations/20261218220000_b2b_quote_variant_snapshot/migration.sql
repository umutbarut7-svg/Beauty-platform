-- Historic requests intentionally remain NULL: today's catalogue cannot prove
-- which physical variant a previous quote referred to.
ALTER TABLE "B2BQuoteRequest" ADD COLUMN "variantSnapshot" JSONB;
ALTER TABLE "B2BQuoteRequest" ADD CONSTRAINT "B2BQuoteRequest_variant_snapshot_shape"
CHECK ("variantSnapshot" IS NULL OR (
  jsonb_typeof("variantSnapshot") = 'object'
  AND "variantSnapshot" ?& ARRAY['brand', 'colorCode', 'modelName', 'seriesName', 'lengthCm', 'packageNetQuantity']
  AND ("variantSnapshot" - ARRAY['brand', 'colorCode', 'modelName', 'seriesName', 'lengthCm', 'packageNetQuantity']) = '{}'::jsonb
  AND jsonb_typeof("variantSnapshot"->'brand') IN ('string', 'null')
  AND jsonb_typeof("variantSnapshot"->'colorCode') IN ('string', 'null')
  AND jsonb_typeof("variantSnapshot"->'modelName') IN ('string', 'null')
  AND jsonb_typeof("variantSnapshot"->'seriesName') IN ('string', 'null')
  AND jsonb_typeof("variantSnapshot"->'lengthCm') IN ('string', 'null')
  AND jsonb_typeof("variantSnapshot"->'packageNetQuantity') IN ('string', 'null')
));
