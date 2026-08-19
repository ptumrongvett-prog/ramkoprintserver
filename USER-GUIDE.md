# Ramko Track — User Guide

**Share on the plant LAN (no login):**  
**http://10.6.1.8:1420/user-guide.html**

Same page is also linked from the Sign-in screen.

Repo copy of this content: keep `public/user-guide.html` in sync when you edit the guide for operators.

**Plant app:** http://10.6.1.8:1420/  
**Cloud UI:** https://a1-ramko-ai-agent.web.app  
**Status / tech:** [STATUS.md](./STATUS.md) · [README.md](./README.md)

---

# English

## 1. Sign-in

| Login | Password | Access |
|---|---|---|
| **admin** | from your supervisor | **Design**, print, Govern, Parts DB |
| **user** | from your supervisor | **Print only** (no label editing) |

- Passwords stay in **this browser only**.
- Locked out? **Forgot password — restore default accounts**.
- **Who printed** is the **employee ID** at print time — not the login name.

## 2. Floor operator — print (user)

1. Open **http://10.6.1.8:1420/**
2. Sign in as **user** with the floor password from your supervisor
3. **Labels** → open the template
4. **Data & Print** → fill the prompts
5. **Part #:** click **Part…** or right-click the field → **Load parts** → search → select  
   - Rows like `1035290-00-G SV` are applied on the label/barcode as `1035290-00-G` so the scan matches the printed text
6. Choose the **printer** for your building (see table below)
7. Click **Print**
8. Enter your **Employee ID** when asked (name is looked up and logged)

**Empty Part list:** press **Load parts**. Relay (`:17777`) and UI (`:1420`) must be running. Use **Ctrl+Shift+R** if the page looks outdated.

**Scan ≠ label number:** re-pick Part #, confirm text and barcode match, then reprint. Discard the old label.

### 2b. Plant printers (choose the right one)

All use port **9100**. Wrong IP sends labels to another building.

| Printer name | IP | Location |
|---|---|---|
| **INJTrainer2** | `10.6.0.22` | Main building |
| **INJTrainer1** | `10.6.0.26` | Main building |
| **INWTrainer** | `10.6.0.29` | West building |
| **SHP** | `10.6.0.31` | Shipping |

## 3. Admin — design & setup

1. Sign in as **admin**
2. **Build** — create/edit labels (drag, double-click to edit, Delete to remove)
3. Save templates; use **Controlled serials** only when numbers must never repeat
4. **Govern** — Parts DB, Today/print activity, passwords, FS01 sync
5. Print flow is the same as **user**, plus **More print options…**

## 4. Plant always-on

| Service | Port | Role |
|---|---|---|
| Vite UI (`npm run dev:lan`) | **1420** | Shop-floor browser |
| Relay (`npm run relay`) | **17777** | Parts, printers, audit, print bridge |

Keep the plant PC logged in (Lock OK; do not Sign out of Windows).

## 5. Part numbers & barcodes

- Catalog comes from the **relay**, not the web bundle.
- Use **Part…** / right-click → **Load parts**.
- Status suffixes after a space (e.g. ` SV`) are stripped for barcode and on-label Part #.
- Before printing, text and barcode must show the **same** number.

## 6. Employee ID

Every print asks for a **valid Employee ID** from the Ramko employee list:

1. Type your employee number
2. App looks up the name — **unknown or blank ID blocks printing**
3. Each print is written to **Firestore** (`printEvents`)
4. **Govern → Today** (admin) shows who printed how many today

Login **user** is only the shared floor account — not the person ID.

Google Sheet PrintTrace is optional / may stay empty if `gcloud` is not on the plant PC — use **Today** instead.

## 7. Do not

1. Print when Part text and barcode disagree  
2. Run two relays on the same `ramko-state.json`  
3. Sign out of the plant Windows session if always-on is required  
4. Save over FS01 templates from a stale browser tab  
5. Share seed passwords outside your admin circle  

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| Old login names (user1…) | Ctrl+Shift+R or restore defaults |
| Empty Part list | Load parts · check relay + `:1420` |
| No printers | Connect print relay |
| Wrong scan value | Re-pick Part # · reprint |
| No employee ID / wrong ID | Printing blocked — enter a valid ID |
| Unknown employee ID | Fix the number; printing stays blocked |

## 9. Roles

| Login | Design | Print | Govern |
|---|---|---|---|
| admin | ✓ | ✓ | ✓ |
| user | — | ✓ | — |

---

# Español

## 1. Inicio de sesión

| Usuario | Contraseña | Acceso |
|---|---|---|
| **admin** | pedir al supervisor | **Diseño**, impresión, Govern, base de Parts |
| **user** | pedir al supervisor | **Solo impresión** (sin editar etiquetas) |

- Las contraseñas quedan **solo en este navegador**.
- ¿Bloqueado? **Forgot password — restore default accounts**.
- **Quién imprimió** es el **ID de empleado** al imprimir — no el nombre de login.

## 2. Operador de piso — imprimir (user)

1. Abrir **http://10.6.1.8:1420/**
2. Entrar como **user** con la contraseña de piso del supervisor
3. **Labels** → abrir la plantilla
4. **Data & Print** → completar los campos
5. **Part #:** botón **Part…** o clic derecho → **Load parts** → buscar → elegir  
   - Filas como `1035290-00-G SV` se aplican en etiqueta/código de barras como `1035290-00-G` para que el escaneo coincida con el texto
6. Elegir la **impresora** de su edificio (ver tabla abajo)
7. Pulsar **Print**
8. Ingresar el **Employee ID** (ID de empleado) cuando se pida (se busca el nombre y se registra)

**Lista de Parts vacía:** pulsar **Load parts**. Deben estar activos el relay (`:17777`) y la UI (`:1420`). Usar **Ctrl+Shift+R** si la página se ve antigua.

**Escaneo ≠ número en la etiqueta:** volver a elegir Part #, confirmar que texto y código de barras coinciden, reimprimir. Descartar la etiqueta vieja.

### 2b. Impresoras de planta (elegir la correcta)

Todas usan el puerto **9100**. Una IP incorrecta envía etiquetas a otro edificio.

| Nombre | IP | Ubicación |
|---|---|---|
| **INJTrainer2** | `10.6.0.22` | Edificio Main |
| **INJTrainer1** | `10.6.0.26` | Edificio Main |
| **INWTrainer** | `10.6.0.29` | Edificio West |
| **SHP** | `10.6.0.31` | Shipping |

## 3. Admin — diseño y configuración

1. Entrar como **admin**
2. **Build** — crear/editar etiquetas (arrastrar, doble clic para editar, Delete para borrar)
3. Guardar plantillas; usar **Controlled serials** solo si los números no deben repetirse
4. **Govern** — Parts DB, actividad de impresión, contraseñas, sync FS01
5. El flujo de impresión es igual que **user**, más **More print options…**

## 4. Equipo de planta siempre encendido

| Servicio | Puerto | Función |
|---|---|---|
| Vite UI (`npm run dev:lan`) | **1420** | Interfaz en el navegador |
| Relay (`npm run relay`) | **17777** | Parts, impresoras, auditoría, puente de impresión |

Mantener la PC de planta con sesión iniciada (se puede bloquear; no cerrar sesión de Windows).

## 5. Números de parte y códigos de barras

- El catálogo viene del **relay**, no del paquete web.
- Usar **Part…** / clic derecho → **Load parts**.
- Sufijos de estado después de un espacio (p. ej. ` SV`) se quitan del código de barras y del Part # en la etiqueta.
- Antes de imprimir, texto y código de barras deben mostrar el **mismo** número.

## 6. ID de empleado

Cada impresión pide un **Employee ID válido** de la lista Ramko:

1. Escriba su número de empleado
2. La app busca el nombre — **ID vacío o desconocido bloquea la impresión**
3. PrintTrace / Today registra **quién** imprimió

El login compartido **user** no identifica a la persona.

## 7. No hacer

1. Imprimir si el texto de Part y el código de barras no coinciden  
2. Ejecutar dos relays con el mismo `ramko-state.json`  
3. Cerrar sesión de Windows en la PC de planta si se necesita always-on  
4. Sobrescribir plantillas FS01 desde una pestaña antigua del navegador  
5. Compartir contraseñas seed fuera del círculo de administradores  

## 8. Solución de problemas

| Problema | Solución |
|---|---|
| Nombres de login viejos (user1…) | Ctrl+Shift+R o restaurar defaults |
| Lista de Parts vacía | Load parts · revisar relay + `:1420` |
| Sin impresoras | Conectar print relay |
| Valor de escaneo incorrecto | Volver a elegir Part # · reimprimir |
| Sin employee ID / ID incorrecto | Impresión bloqueada — ingresar un ID válido |
| Employee ID desconocido | Corregir el número; la impresión sigue bloqueada |

## 9. Roles

| Login | Diseño | Impresión | Govern |
|---|---|---|---|
| admin | ✓ | ✓ | ✓ |
| user | — | ✓ | — |

---

## More docs

| Need | Doc |
|---|---|
| Status / backlog | [STATUS.md](./STATUS.md) |
| Install / deploy | [README.md](./README.md) |
| Thermal / Zebra | [THERMAL-PRINT.md](./THERMAL-PRINT.md) |
| Relay API | [server/README.md](./server/README.md) |
