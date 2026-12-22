package ru.tpskym.workshop

import org.junit.Test
import org.junit.Assert.assertEquals

class PromotionWidgetTest {
    @Test fun widgetFormat(){
        assertEquals("420,5 ₽",promotionValue("expense",420.5))
        assertEquals("900 ₽",promotionValue("sales",900.0))
        assertEquals("8,41%",promotionValue("ratio",8.41))
        assertEquals("0%",promotionValue("ratio",0.0))
        assertEquals("—",promotionValue("ratio",null))
        assertEquals("—",promotionValue("cart",Double.NaN))
        assertEquals("0",promotionValue("modelOrders",0.0))
        assertEquals(listOf("views","clicks","expense","sales","cart","orders","modelOrders","ratio"),promotionFields)
    }
}
