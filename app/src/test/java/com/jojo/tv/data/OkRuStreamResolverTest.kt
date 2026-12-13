package com.jojo.tv.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test

class OkRuStreamResolverTest {
    @Test
    fun mapsOkRuQualityNamesToPixelHeights() {
        assertEquals(720, OkRuStreamResolver.qualityHeight("hd"))
        assertEquals(480, OkRuStreamResolver.qualityHeight("sd"))
        assertEquals(1080, OkRuStreamResolver.qualityHeight("full"))
        assertEquals(360, OkRuStreamResolver.qualityHeight("low"))
    }

    @Test
    fun prefers720pInsteadOf1080pWhenBothArePublished() {
        val selected = OkRuStreamResolver.selectPreferredVariant(
            listOf(
                OkRuVideoVariant("full", "https://cdn.example/full.mp4", 1080),
                OkRuVideoVariant("hd", "https://cdn.example/hd.mp4", 720),
                OkRuVideoVariant("sd", "https://cdn.example/sd.mp4", 480),
            )
        )
        assertNotNull(selected)
        assertEquals("hd", selected?.name)
        assertEquals(720, selected?.height)
    }

    @Test
    fun automaticModePrefers480pOrLowerAndFallsBackToSmallestAvailable() {
        val preferred = OkRuStreamResolver.selectAutoVariant(listOf(
            OkRuVideoVariant("hd", "https://cdn.example/hd.mp4", 720),
            OkRuVideoVariant("sd", "https://cdn.example/sd.mp4", 480),
            OkRuVideoVariant("low", "https://cdn.example/low.mp4", 360),
        ))
        assertEquals("sd", preferred?.name)
        assertEquals(480, preferred?.height)
        val fallback = OkRuStreamResolver.selectAutoVariant(listOf(OkRuVideoVariant("hd", "https://cdn.example/hd.mp4", 720)))
        assertEquals("hd", fallback?.name)
    }

    @Test
    fun fallsBackToBestAvailableQualityAtOrBelow720p() {
        val selected = OkRuStreamResolver.selectPreferredVariant(
            listOf(
                OkRuVideoVariant("full", "https://cdn.example/full.mp4", 1080),
                OkRuVideoVariant("sd", "https://cdn.example/sd.mp4", 480),
                OkRuVideoVariant("low", "https://cdn.example/low.mp4", 360),
            )
        )
        assertEquals("sd", selected?.name)
    }

    @Test
    fun refusesVariantsAbove720pWhenNoCompatibleRenditionExists() {
        val selected = OkRuStreamResolver.selectPreferredVariant(
            listOf(
                OkRuVideoVariant("ultra", "https://cdn.example/ultra.mp4", 2160),
                OkRuVideoVariant("full", "https://cdn.example/full.mp4", 1080),
            )
        )
        org.junit.Assert.assertEquals(null, selected)
    }
}
