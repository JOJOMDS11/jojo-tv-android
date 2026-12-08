package com.jojo.tv.data

import org.junit.Assert.assertEquals
import org.junit.Test

class DailymotionUrlNormalizerTest {
    @Test
    fun publicVideoUsesSharedLibraryGeoPlayerId() {
        assertEquals(
            "https://geo.dailymotion.com/player/jojoPlayer42.html?video=x7tgad0",
            DailymotionUrlNormalizer.embedUrl(
                rawUrl = "https://www.dailymotion.com/video/x7tgad0",
                sourceVideoId = "x7tgad0",
                playerId = "jojoPlayer42",
            ),
        )
    }

    @Test
    fun existingGeoEmbedIsPreservedEvenWhenVideoIdIsAlsoPresent() {
        assertEquals(
            "https://geo.dailymotion.com/player/eventPlayer7.html?video=x7tgad0",
            DailymotionUrlNormalizer.embedUrl(
                rawUrl = "https://geo.dailymotion.com/player/eventPlayer7.html?video=x7tgad0",
                sourceVideoId = "match-internal-id",
                playerId = "sharedPlayer1",
            ),
        )
    }

    @Test
    fun missingSharedPlayerUsesOfficialDailymotionEmbedFallback() {
        assertEquals(
            "https://www.dailymotion.com/embed/video/x7tgad0",
            DailymotionUrlNormalizer.embedUrl(
                rawUrl = "https://www.dailymotion.com/video/x7tgad0",
            ),
        )
    }

    @Test
    fun shortLinkUsesItsVideoIdInsteadOfAnyInternalRecordId() {
        assertEquals(
            "https://geo.dailymotion.com/player/jojoPlayer42.html?video=x7tgad0",
            DailymotionUrlNormalizer.embedUrl(
                rawUrl = "https://dai.ly/x7tgad0",
                sourceVideoId = "match-12345",
                playerId = "jojoPlayer42",
            ),
        )
    }

    @Test
    fun rejectsUntrustedHostsAndMalformedGeoEmbeds() {
        assertEquals(
            "",
            DailymotionUrlNormalizer.embedUrl("https://evil.example/video/x7tgad0", "x7tgad0", "player1"),
        )
        assertEquals(
            "",
            DailymotionUrlNormalizer.embedUrl("https://geo.dailymotion.com/player/player1.html?video=bad"),
        )
    }
}
