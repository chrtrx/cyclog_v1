-- ═══════════════════════════════════════════════════════════
-- Migration 027 – Indoor-Erkennung aus Strava statt aus einem Schalter
--
-- Migration 025 hat die Rolle als eigenes Rad modelliert: man markiert ein
-- Rad als Rolle und steckt ein anderes darauf (trainer_mounts). Das verlangt
-- einen Zustand, den der Nutzer pflegen muss. Vergisst er ihn beim
-- Radwechsel, landen die Kilometer stillschweigend auf der falschen Kette.
-- In der Praxis ist die Mechanik nie in Betrieb gegangen.
--
-- Strava weiß beides schon:
--   welches Rad  ->  die Ausrüstung an der Aktivität
--   drinnen?     ->  sport_type = 'VirtualRide'
--
-- Damit braucht die App keinen Zustand mehr, sondern nur noch eine
-- Entscheidung je Tracker: Sollen Indoor-Kilometer mitzählen? Die Kette sagt
-- immer ja, die Bremsbeläge immer nein - das veraltet nicht.
-- ═══════════════════════════════════════════════════════════

-- 1) Kennzeichen je Fahrt. Gefüllt vom Webhook und vom Backfill.
ALTER TABLE ride_metrics ADD COLUMN IF NOT EXISTS indoor boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS ride_metrics_indoor_idx
  ON ride_metrics (user_id, bike_id) WHERE indoor;

-- 2) Mitzählen ist künftig der Normalfall: bikes.km kommt vom
--    Strava-Odometer und enthält die Indoor-Kilometer ohnehin, sobald die
--    Fahrt am richtigen Rad hängt. Nur wo der Haken fehlt, wird abgezogen.
--
--    Der Block läuft genau einmal: Danach steht der Vorgabewert auf true,
--    die Bedingung greift nicht mehr. Ohne diese Sperre würde der Workflow
--    bei jedem Lauf alle Haken wieder setzen, die der Nutzer entfernt hat.
DO $$
BEGIN
  IF (SELECT column_default FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trackers'
         AND column_name = 'counts_indoor') IS DISTINCT FROM 'true' THEN
    UPDATE trackers SET counts_indoor = true WHERE NOT counts_indoor;
    ALTER TABLE trackers ALTER COLUMN counts_indoor SET DEFAULT true;
  END IF;
END $$;

-- 3) Indoor-Kilometer je Rad – jetzt direkt aus den Fahrten, ohne Umweg
--    über Aufsteck-Zeiträume. SECURITY INVOKER, die RLS gilt weiter.
CREATE OR REPLACE FUNCTION public.indoor_km_by_bike(p_user_id uuid)
RETURNS TABLE (bike_id uuid, km numeric, rides bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT r.bike_id,
         ROUND(COALESCE(SUM(r.distance_km), 0)::numeric, 1) AS km,
         COUNT(*) AS rides
  FROM ride_metrics r
  WHERE r.user_id = p_user_id
    AND r.indoor
    AND r.bike_id IS NOT NULL
  GROUP BY r.bike_id
$$;

GRANT EXECUTE ON FUNCTION public.indoor_km_by_bike(uuid) TO authenticated, service_role;

-- 4) Die Rollen-Mechanik aus 025 entfällt.
--    Migration 025 bleibt als Datei bestehen und legt beides bei jedem Lauf
--    kurz wieder an; dieser Schritt räumt es danach wieder ab. Eine bereits
--    angewendete Migration nachträglich umzuschreiben wäre die schlechtere
--    Alternative - dann stimmte die Historie nicht mehr.
DROP TABLE IF EXISTS trainer_mounts;
ALTER TABLE bikes DROP COLUMN IF EXISTS is_trainer;
