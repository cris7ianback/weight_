# Kit de Publicación — Weight en Google Play Console

Todo listo para copiar y pegar apenas Google apruebe tu verificación de identidad.

---

## 1. Datos básicos al crear la app

- **Nombre de la app**: `Weight`
- **Idioma predeterminado**: `Español (Latinoamérica)` (o `Español (España)`)
- **App o juego**: `App`
- **Gratis o de pago**: `Gratis` *(monetización mediante compra única **Weight Pro**)*
- **Categoría**: `Herramientas`
- **Política de privacidad**: `https://cris7ianback.github.io/weight_/privacy-policy.html`
- **Sitio web**: `https://github.com/cris7ianback/weight_`

---

## 2. Ficha de Google Play Store (Copiar y pegar)

### Título de la app (máx. 30 caracteres)
```text
Weight: Espacio y Duplicados
```

### Descripción breve (máx. 80 caracteres)
```text
Analizador de espacio, limpiador de basura y duplicados SHA-256. Sin anuncios.
```

### Descripción completa (máx. 4000 caracteres)
```text
Weight es un analizador de almacenamiento minimalista y limpiador inteligente diseñado para saber en segundos qué ocupa espacio en tu Android, sin publicidad ni rastreadores.

Todo el análisis se ejecuta 100% de forma local en tu dispositivo: tus archivos nunca salen de tu teléfono.

FUNCIONES PRINCIPALES (GRATIS)
• Explorador de espacio: descubre al instante qué carpetas y archivos pesan más, con porcentajes visuales y desglose por tipo (videos, imágenes, documentos, APKs y más).
• Top 100, Olvidados (+6 meses) y Carpetas vacías: encuentra rápido archivos grandes que ya no usas.
• Búsqueda global por extensión: filtra todo tu almacenamiento con patrones como *.mp4, *.apk o *.pdf.
• Limpiador seguro de basura: elimina caché oculta de miniaturas (.thumbnails), instaladores APK antiguos, archivos temporales (.tmp, .log, .bak) y carpetas vacías.
• Detector exacto de duplicados (SHA-256): compara archivos por contenido real —no solo por nombre— con vista previa de fotos y filtros por categoría.
• Gestor de aplicaciones: revisa tus apps instaladas con sus iconos reales, peso de APK, acceso rápido a Info/Caché y desinstalador nativo.
• Monitor de hardware: consulta RAM y almacenamiento en vivo, batería (temperatura, voltaje y salud), procesador, pantalla (resolución y Hz) y exporta el reporte.
• Diseño minimalista y adaptable: tema Oscuro y Claro, optimizado para teléfonos y tablets.

WEIGHT PRO (PAGO ÚNICO DE POR VIDA · SIN SUSCRIPCIONES)
• Mapa visual interactivo (Treemap) para explorar tu almacenamiento de un vistazo.
• Selección inteligente en 1 toque ("Conservar 1 de c/u") en archivos repetidos.
• Limpiador avanzado de Galería, capturas de pantalla, videos gigantes (+100 MB) y medios pesados de WhatsApp y Telegram.

PRIVACIDAD PRIMERO
Sin anuncios. Sin cuentas. Sin telemetría. Weight funciona completamente sin conexión.
```

### Notas de la versión (`1.3.0`)
```text
• Lanzamiento inicial de Weight para Google Play.
• Analizador de almacenamiento, limpiador de basura, detector exacto de duplicados SHA-256, gestor de apps y monitor de hardware.
• Disponible Weight Pro (pago único de por vida, sin anuncios ni suscripciones).
```

---

## 3. Producto integrado en la app (Weight Pro)

En **Monetizar con Play → Productos → Productos integrados en la app → Crear producto**:
- **ID de producto (EXACTO)**: `weight_pro_unlock`
- **Nombre**: `Weight Pro`
- **Descripción**: `Desbloqueo único de por vida: Mapa Treemap interactivo, limpieza en 1 toque de duplicados y limpiador de Galería, capturas, videos +100 MB y WhatsApp.`
- **Precio sugerido**: `US$ 2.99` (o `US$ 3.99`)
- **Estado**: pulsa **Activar**.

---

## 4. Seguridad de los datos (Data Safety)

- **¿Tu app recopila o comparte alguno de los tipos de datos de usuarios obligatorios?**: **No**
- **¿Todos los datos se cifran en tránsito?**: N/A (no envía datos a servidores).
- **Anuncios**: **No, mi app no contiene anuncios**.

---

## 5. Declaración de permisos sensibles (Copiar y pegar)

### A. Acceso a todos los archivos (`MANAGE_EXTERNAL_STORAGE`)
- **Caso de uso**: **Gestión de archivos / Analizador y limpiador de almacenamiento (File management)**.
- **Explicación para revisores (en inglés + español, recomendado por Google)**:
```text
Weight's core functionality is analyzing internal storage to show folder sizes, identifying duplicate files via SHA-256 content hashing, detecting leftover temporary/APK files and empty directories, and allowing the user to review and delete user-selected files across all directories. Scoped storage / MediaStore APIs do not provide access to arbitrary non-media folders, hidden .thumbnails caches, empty directories, or cross-folder disk usage calculation required for a full disk usage analyzer. All scanning happens 100% locally offline.
```
- **Video corto (20–30 s)**: graba tu pantalla abriendo Weight, concediendo el permiso, escaneando carpetas, viendo duplicados y abriendo la pestaña Basura. Súbelo como YouTube *Oculto (Unlisted)* y pega el link.

### B. Consulta de paquetes (`QUERY_ALL_PACKAGES`)
- **Caso de uso**: **Gestión de aplicaciones instaladas / Utilidad del dispositivo**.
- **Explicación para revisores**:
```text
Weight includes an Apps tab that lists user-installed applications sorted by APK size so users can identify heavy apps, inspect system App Info/Cache settings, or launch the standard Android uninstall dialog. Installed package data is never collected, stored, or transmitted off the device.
```

---

## 6. Gráficos listos en esta carpeta

- `play-store-assets/icon-512.png` → Ícono de la app (**512×512 px**, PNG)
- `play-store-assets/feature-graphic-1024x500.png` → Gráfico de funciones (**1024×500 px**, PNG)
- **Capturas de pantalla**: toma 4–6 capturas directo desde tu teléfono (Espacio, Mapa Treemap, Basura, Repetidos, Apps, Hardware).
