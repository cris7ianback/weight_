package com.cris7ianback.weight.core

import android.app.Activity
import android.content.Context
import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.PurchasesUpdatedListener
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.cris7ianback.weight.BuildConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class BillingManager(context: Context) : PurchasesUpdatedListener {
    companion object {
        const val PRODUCT_ID_PRO = "weight_pro_unlock"
        private const val PREFS_NAME = "weight_billing"
        private const val KEY_PRO_UNLOCKED = "pro_unlocked"
        private const val DEFAULT_PRICE_LABEL = "Pago único"
    }

    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val _isPro = MutableStateFlow(
        if (!BuildConfig.IS_PLAY_STORE) true else prefs.getBoolean(KEY_PRO_UNLOCKED, false)
    )
    val isPro: StateFlow<Boolean> = _isPro.asStateFlow()

    private val _priceLabel = MutableStateFlow(DEFAULT_PRICE_LABEL)
    val priceLabel: StateFlow<String> = _priceLabel.asStateFlow()

    private val _statusMessage = MutableStateFlow("")
    val statusMessage: StateFlow<String> = _statusMessage.asStateFlow()

    private var productDetails: ProductDetails? = null
    private var billingClient: BillingClient? = null

    init {
        if (BuildConfig.IS_PLAY_STORE) {
            billingClient = BillingClient.newBuilder(appContext)
                .setListener(this)
                .enablePendingPurchases(
                    PendingPurchasesParams.newBuilder()
                        .enableOneTimeProducts()
                        .build()
                )
                .enableAutoServiceReconnection()
                .build()
            connect()
        }
    }

    private fun connect(onConnected: (() -> Unit)? = null) {
        val client = billingClient ?: return
        if (client.isReady) {
            onConnected?.invoke()
            return
        }
        client.startConnection(object : BillingClientStateListener {
            override fun onBillingSetupFinished(billingResult: BillingResult) {
                if (billingResult.responseCode == BillingClient.BillingResponseCode.OK) {
                    queryProductDetails()
                    queryExistingPurchases(silent = true)
                    onConnected?.invoke()
                }
            }

            override fun onBillingServiceDisconnected() {
                // Will reconnect automatically on next user action
            }
        })
    }

    private fun queryProductDetails() {
        val client = billingClient ?: return
        if (!client.isReady) return
        val product = QueryProductDetailsParams.Product.newBuilder()
            .setProductId(PRODUCT_ID_PRO)
            .setProductType(BillingClient.ProductType.INAPP)
            .build()
        val params = QueryProductDetailsParams.newBuilder()
            .setProductList(listOf(product))
            .build()
        client.queryProductDetailsAsync(params) { result, queryResult ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                val details = queryResult.productDetailsList.firstOrNull { it.productId == PRODUCT_ID_PRO }
                if (details != null) {
                    productDetails = details
                    val formatted = details.oneTimePurchaseOfferDetails?.formattedPrice
                    if (!formatted.isNullOrBlank()) {
                        _priceLabel.value = formatted
                    }
                }
            }
        }
    }

    fun restorePurchases() {
        if (!BuildConfig.IS_PLAY_STORE) {
            _isPro.value = true
            return
        }
        _statusMessage.value = "Comprobando compras en Google Play..."
        connect {
            queryExistingPurchases(silent = false)
        }
    }

    private fun queryExistingPurchases(silent: Boolean) {
        val client = billingClient ?: return
        if (!client.isReady) return
        val params = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP)
            .build()
        client.queryPurchasesAsync(params) { result, purchases ->
            if (result.responseCode != BillingClient.BillingResponseCode.OK) {
                if (!silent) {
                    _statusMessage.value = "No se pudo conectar con Google Play."
                }
                return@queryPurchasesAsync
            }
            var foundPro = false
            for (purchase in purchases) {
                if (purchase.products.contains(PRODUCT_ID_PRO) &&
                    purchase.purchaseState == Purchase.PurchaseState.PURCHASED
                ) {
                    foundPro = true
                    grantPro(purchase)
                }
            }
            if (!silent) {
                _statusMessage.value = if (foundPro) {
                    "Weight Pro restaurado correctamente."
                } else {
                    "No se encontró ninguna compra previa en esta cuenta."
                }
            }
        }
    }

    fun launchPurchase(activity: Activity) {
        if (!BuildConfig.IS_PLAY_STORE) {
            _isPro.value = true
            return
        }
        val client = billingClient ?: return
        if (!client.isReady) {
            _statusMessage.value = "Conectando con Google Play..."
            connect { launchPurchaseInternal(activity) }
            return
        }
        launchPurchaseInternal(activity)
    }

    private fun launchPurchaseInternal(activity: Activity) {
        val client = billingClient ?: return
        val details = productDetails
        if (details == null) {
            queryProductDetails()
            _statusMessage.value = "Producto no disponible aún en Google Play. Intenta de nuevo en unos segundos."
            return
        }
        val productDetailsParams = BillingFlowParams.ProductDetailsParams.newBuilder()
            .setProductDetails(details)
            .build()
        val flowParams = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(listOf(productDetailsParams))
            .build()
        val res = client.launchBillingFlow(activity, flowParams)
        if (res.responseCode != BillingClient.BillingResponseCode.OK) {
            _statusMessage.value = "No se pudo iniciar la compra (${res.debugMessage.ifBlank { res.responseCode.toString() }})."
        }
    }

    override fun onPurchasesUpdated(billingResult: BillingResult, purchases: List<Purchase>?) {
        when (billingResult.responseCode) {
            BillingClient.BillingResponseCode.OK -> {
                purchases?.forEach { purchase ->
                    if (purchase.products.contains(PRODUCT_ID_PRO)) {
                        when (purchase.purchaseState) {
                            Purchase.PurchaseState.PURCHASED -> {
                                grantPro(purchase)
                                _statusMessage.value = "¡Gracias! Weight Pro desbloqueado de por vida."
                            }
                            Purchase.PurchaseState.PENDING -> {
                                _statusMessage.value = "Compra pendiente de confirmación en Google Play."
                            }
                            else -> Unit
                        }
                    }
                }
            }
            BillingClient.BillingResponseCode.USER_CANCELED -> {
                _statusMessage.value = ""
            }
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> {
                setProUnlocked(true)
                _statusMessage.value = "Ya tenías Weight Pro. ¡Desbloqueado!"
            }
            else -> {
                _statusMessage.value = "Error en Google Play (${billingResult.responseCode})."
            }
        }
    }

    private fun grantPro(purchase: Purchase) {
        setProUnlocked(true)
        val client = billingClient ?: return
        if (!purchase.isAcknowledged && client.isReady) {
            val ackParams = AcknowledgePurchaseParams.newBuilder()
                .setPurchaseToken(purchase.purchaseToken)
                .build()
            client.acknowledgePurchase(ackParams) { /* acknowledged */ }
        }
    }

    private fun setProUnlocked(unlocked: Boolean) {
        _isPro.value = unlocked
        prefs.edit().putBoolean(KEY_PRO_UNLOCKED, unlocked).apply()
    }

    fun clearStatus() {
        _statusMessage.value = ""
    }

    fun destroy() {
        billingClient?.endConnection()
        billingClient = null
    }
}
