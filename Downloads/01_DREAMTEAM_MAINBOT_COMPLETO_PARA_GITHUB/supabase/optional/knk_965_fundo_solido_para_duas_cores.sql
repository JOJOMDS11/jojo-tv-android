-- OPCIONAL — KNK #965: converter um FUNDO SÓLIDO já salvo em degradê com duas cores.
-- Execute manualmente no Supabase SQL Editor APENAS se quiser atualizar essa carta antiga.
-- Não sorteia novas bordas. Não altera outras cartas. Não roda no deploy do bot.
-- Seguro para executar várias vezes: só altera quando o fundo ainda tem uma cor.
BEGIN;
DO $knk_upgrade$
DECLARE
    v_card RECORD;
    v_first TEXT;
    v_second TEXT;
    v_try INTEGER;
    v_distance DOUBLE PRECISION;
    v_a BYTEA;
    v_b BYTEA;
BEGIN
    SELECT id, player_name, rarity, custom_background, fundo_cor1, fundo_cor2
      INTO v_card FROM user_cards WHERE id=965 FOR UPDATE;

    IF NOT FOUND THEN
        RAISE NOTICE 'A carta #965 não existe. Sem alterações.';
        RETURN;
    END IF;
    IF LOWER(TRIM(COALESCE(v_card.player_name,''))) <> 'knk'
       OR LOWER(TRIM(COALESCE(v_card.rarity,''))) <> 'prime purple' THEN
        RAISE NOTICE '#965 não é KNK de raridade Purple Prime. Sem alterações.';
        RETURN;
    END IF;
    IF NULLIF(TRIM(COALESCE(v_card.fundo_cor2,'')),'') IS NOT NULL
       OR POSITION('|' IN COALESCE(v_card.custom_background,'')) > 0 THEN
        RAISE NOTICE 'KNK #965 já possui fundo de duas cores. Sem alterações.';
        RETURN;
    END IF;
    v_first := UPPER(TRIM(COALESCE(NULLIF(v_card.fundo_cor1,''),v_card.custom_background,'')));
    IF v_first !~ '^#[0-9A-F]{6}$' THEN
        RAISE NOTICE 'KNK #965 não tem cor de fundo sólida válida. Sem alterações.';
        RETURN;
    END IF;

    v_a := DECODE(SUBSTRING(v_first FROM 2),'hex');
    FOR v_try IN 1..100 LOOP
        v_second := '#' || UPPER(LPAD(TO_HEX(FLOOR(RANDOM()*16777216)::INTEGER),6,'0'));
        v_b := DECODE(SUBSTRING(v_second FROM 2),'hex');
        v_distance := SQRT(
            POWER(GET_BYTE(v_a,0)-GET_BYTE(v_b,0),2) +
            POWER(GET_BYTE(v_a,1)-GET_BYTE(v_b,1),2) +
            POWER(GET_BYTE(v_a,2)-GET_BYTE(v_b,2),2)
        );
        EXIT WHEN v_distance > 110;
    END LOOP;
    IF v_distance <= 110 THEN
        v_second := CASE WHEN v_first='#00FF77' THEN '#FF0088' ELSE '#00FF77' END;
    END IF;
    UPDATE user_cards
       SET fundo_cor1=v_first,
           fundo_cor2=v_second,
           custom_background=v_first || '|' || v_second
     WHERE id=965;
    RAISE NOTICE 'KNK #965: fundo atualizado para % + %.',v_first,v_second;
END;
$knk_upgrade$;
COMMIT;

SELECT id,player_name,rarity,fundo_cor1,fundo_cor2,custom_background
  FROM user_cards WHERE id=965;
