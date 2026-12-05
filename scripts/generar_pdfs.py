# Genera las guías en PDF del aula Recta Viva. Uso: python3 scripts/generar_pdfs.py
import os
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import cm, mm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image, KeepTogether
from reportlab.pdfgen import canvas as cv
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.fonts import addMapping

# Fuente con todos los signos matemáticos (menos, multiplicación, superíndices).
_D = '/usr/share/fonts/truetype/dejavu/'
for nombre, archivo in [('Sans', 'DejaVuSans.ttf'), ('Sans-Bold', 'DejaVuSans-Bold.ttf'), ('Sans-Oblique', 'DejaVuSans-Oblique.ttf'), ('Sans-BoldOblique', 'DejaVuSans-BoldOblique.ttf')]:
    pdfmetrics.registerFont(TTFont(nombre, _D + archivo))
addMapping('Sans', 0, 0, 'Sans'); addMapping('Sans', 1, 0, 'Sans-Bold'); addMapping('Sans', 0, 1, 'Sans-Oblique'); addMapping('Sans', 1, 1, 'Sans-BoldOblique')

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF = os.path.join(RAIZ, 'public', 'pdf')
ESCUDO_ORIGINAL = os.path.join(RAIZ, 'public', 'img', 'escudo.png')

def _escudo_liviano():
    # Versión pequeña del escudo para que las guías pesen poco y se descarguen rápido con datos móviles.
    try:
        from PIL import Image as PILImage
        import tempfile
        ruta = os.path.join(tempfile.gettempdir(), 'escudo_pdf.png')
        im = PILImage.open(ESCUDO_ORIGINAL).convert('RGBA')
        im.thumbnail((140, 140))
        im.save(ruta, optimize=True)
        return ruta
    except Exception:
        return ESCUDO_ORIGINAL

ESCUDO = _escudo_liviano()
VERDE = colors.HexColor('#1d5842'); BANDERA = colors.HexColor('#92d050'); AMARILLO = colors.HexColor('#ffff00')
SUAVE = colors.HexColor('#eef6e6'); GRIS = colors.HexColor('#55665c')

est = getSampleStyleSheet()
T = ParagraphStyle('t', parent=est['Title'], fontName='Sans-Bold', textColor=VERDE, fontSize=19, leading=23, spaceAfter=4)
S = ParagraphStyle('s', parent=est['Normal'], fontName='Sans', textColor=GRIS, fontSize=10.5, alignment=1, spaceAfter=10)
H = ParagraphStyle('h', parent=est['Heading2'], fontName='Sans-Bold', keepWithNext=1, textColor=VERDE, fontSize=13.5, spaceBefore=10, spaceAfter=4)
N = ParagraphStyle('n', parent=est['Normal'], fontName='Sans', fontSize=10.5, leading=15.5, spaceAfter=5)
L = ParagraphStyle('l', parent=N, leftIndent=14, bulletIndent=2)

def encabezado(c, doc):
    c.saveState()
    w, h = letter
    c.setFillColor(VERDE); c.rect(0, h - 2.3 * cm, w, 2.3 * cm, fill=1, stroke=0)
    c.setFillColor(BANDERA); c.rect(0, h - 2.5 * cm, w / 2, 0.2 * cm, fill=1, stroke=0)
    c.setFillColor(AMARILLO); c.rect(w / 2, h - 2.5 * cm, w / 2, 0.2 * cm, fill=1, stroke=0)
    c.drawImage(ESCUDO, 1.2 * cm, h - 2.1 * cm, 1.9 * cm, 1.9 * cm, mask='auto')
    c.setFillColor(colors.white); c.setFont('Sans-Bold', 13)
    c.drawString(3.4 * cm, h - 1.1 * cm, 'Institución Educativa Palmasoriana')
    c.setFont('Sans', 9.5)
    c.drawString(3.4 * cm, h - 1.65 * cm, 'Aula virtual Recta Viva. Matemáticas, grado noveno. Planeta Rica, Córdoba')
    c.setFillColor(GRIS); c.setFont('Sans-Oblique', 8.5)
    c.drawCentredString(w / 2, 1.1 * cm, 'Renacimos fortaleciendo un nuevo proceso educativo.   Página %d' % doc.page)
    c.restoreState()

def documento(nombre, partes):
    doc = SimpleDocTemplate(os.path.join(PDF, nombre), pagesize=letter, topMargin=3.1 * cm, bottomMargin=2 * cm,
                            leftMargin=2 * cm, rightMargin=2 * cm, title=nombre.replace('_', ' ').replace('.pdf', ''), author='Docente de matemáticas')
    doc.build(partes, onFirstPage=encabezado, onLaterPages=encabezado)

def datos_estudiante():
    t = Table([['Nombre:', '', 'Fecha:', '']], colWidths=[2 * cm, 9 * cm, 1.6 * cm, 4.4 * cm])
    t.setStyle(TableStyle([('LINEBELOW', (1, 0), (1, 0), 0.8, GRIS), ('LINEBELOW', (3, 0), (3, 0), 0.8, GRIS),
                           ('FONTNAME', (0, 0), (-1, -1), 'Sans-Bold'), ('TEXTCOLOR', (0, 0), (-1, -1), VERDE)]))
    return t

def tabla_vacia(enc, filas, anchos, datos=None):
    contenido = [enc] + (datos or [['' for _ in enc] for _ in range(filas)])
    t = Table(contenido, colWidths=anchos, rowHeights=[0.8 * cm] * len(contenido))
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, 0), VERDE), ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                           ('FONTNAME', (0, 0), (-1, 0), 'Sans-Bold'), ('GRID', (0, 0), (-1, -1), 0.6, colors.HexColor('#9fb895')),
                           ('ALIGN', (0, 0), (-1, -1), 'CENTER'), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                           ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, SUAVE])]))
    return t

def caja(texto):
    t = Table([[Paragraph(texto, N)]], colWidths=[17 * cm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), SUAVE), ('BOX', (0, 0), (-1, -1), 1.2, BANDERA),
                           ('LEFTPADDING', (0, 0), (-1, -1), 10), ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    return t

def lineas(n):
    t = Table([[''] for _ in range(n)], colWidths=[17 * cm], rowHeights=[0.85 * cm] * n)
    t.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, -1), 0.5, colors.HexColor('#b9c7b2'))]))
    return t

def li(t):
    return Paragraph(t, L, bulletText='•')

# ---------- Guía de la sesión 1 ----------
def guia1():
    p = [Paragraph('Guía de la sesión 1: Qué cambia y qué se mantiene', T),
         Paragraph('Variables y relación funcional. Para imprimir o trabajar sin conexión.', S), datos_estudiante(), Spacer(1, 8),
         caja('<b>Objetivo:</b> identificar la relación de dependencia entre 2 variables en situaciones cotidianas y representarla en tablas de valores.'),
         Paragraph('1. La situación del mototaxi', H),
         Paragraph('Un mototaxi en Planeta Rica cobra <b>$2.000 por arrancar</b> y <b>$1.000 por cada kilómetro</b>. Completa la tabla.', N),
         tabla_vacia(['Kilómetros (x)', '0', '1', '2', '3', '4', '5', '6', '8'], 1, [3.4 * cm] + [1.7 * cm] * 8,
                     [['Valor a pagar (y)', '$2.000', '', '', '', '', '', '', '']]),
         Spacer(1, 6),
         li('¿Cuánto aumenta el valor cada vez que se recorre un kilómetro más? ______________'),
         li('¿Cuál es la variable independiente? ______________  ¿Y la dependiente? ______________'),
         li('Si un viaje costó $9.000, ¿cuántos kilómetros se recorrieron? ______________'),
         Paragraph('2. Identifico las variables', H),
         tabla_vacia(['Situación', 'Variable independiente', 'Variable dependiente'], 0, [6.6 * cm, 5.2 * cm, 5.2 * cm],
                     [['Litros de leche y valor pagado', '', ''], ['Horas trabajadas en la finca y pago', '', ''],
                      ['Metros cúbicos de agua y valor del recibo', '', ''], ['Raspados vendidos y ganancia', '', '']]),
         Paragraph('3. Mi propia tabla', H),
         Paragraph('Piensa en una situación de tu casa, como el valor de unas libras de arroz o un servicio que se paga por horas. Escribe la situación y completa al menos 4 valores.', N),
         Paragraph('Situación: ____________________________________________________________', N),
         tabla_vacia(['x', '', '', '', '', ''], 1, [2.5 * cm] + [2.9 * cm] * 5, [['y', '', '', '', '', '']]),
         KeepTogether([Paragraph('4. Síntesis', H), caja('Si x son los kilómetros y y el valor a pagar, la regla del mototaxi es <b>y = 1.000x + 2.000</b>. A una regla de este tipo la llamamos <b>función lineal</b> y su forma general es <b>f(x) = mx + b</b>.')]),
         Paragraph('Semáforo de autoevaluación: marca con una X.', H),
         tabla_vacia(['Verde: entendí y puedo explicarlo', 'Amarillo: necesito practicar', 'Rojo: necesito ayuda'], 1, [5.8 * cm, 5.6 * cm, 5.6 * cm])]
    documento('guia_sesion1.pdf', p)

# ---------- Papel milimetrado ----------
def papel():
    ruta = os.path.join(PDF, 'papel_milimetrado.pdf')
    c = cv.Canvas(ruta, pagesize=letter)
    c.setTitle('Papel milimetrado'); c.setAuthor('Docente de matemáticas')
    w, h = letter

    class D: page = 1
    for pagina in range(2):
        D.page = pagina + 1
        encabezado(c, D)
        c.setFillColor(VERDE); c.setFont('Sans-Bold', 12)
        c.drawString(2 * cm, h - 3.2 * cm, 'Papel milimetrado para graficar funciones lineales')
        c.setFillColor(colors.black); c.setFont('Sans', 10)
        c.drawString(2 * cm, h - 3.9 * cm, 'Nombre: ____________________________________   Función: y = ______________')
        x0, y0, ancho, alto = 2 * cm, 2 * cm, 17 * cm, 20.5 * cm
        n_x = int(ancho / mm); n_y = int(alto / mm)
        for i in range(n_x + 1):
            c.setStrokeColor(colors.HexColor('#7fc23b') if i % 10 == 0 else colors.HexColor('#cfe6bd'))
            c.setLineWidth(0.8 if i % 10 == 0 else 0.25)
            c.line(x0 + i * mm, y0, x0 + i * mm, y0 + n_y * mm)
        for j in range(n_y + 1):
            c.setStrokeColor(colors.HexColor('#7fc23b') if j % 10 == 0 else colors.HexColor('#cfe6bd'))
            c.setLineWidth(0.8 if j % 10 == 0 else 0.25)
            c.line(x0, y0 + j * mm, x0 + n_x * mm, y0 + j * mm)
        cx = x0 + 80 * mm; cy = y0 + 100 * mm
        c.setStrokeColor(VERDE); c.setLineWidth(1.6)
        c.line(x0, cy, x0 + n_x * mm, cy); c.line(cx, y0, cx, y0 + n_y * mm)
        c.setFillColor(VERDE); c.setFont('Sans-Bold', 11)
        c.drawString(x0 + n_x * mm - 4 * mm, cy + 2 * mm, 'x'); c.drawString(cx + 2 * mm, y0 + n_y * mm - 5 * mm, 'y')
        c.setFont('Sans', 7)
        for k in range(-8, 10):
            if k: c.drawCentredString(cx + k * 10 * mm, cy - 3.2 * mm, str(k).replace('-', '\u2212'))
        for k in range(-10, 11):
            if k: c.drawRightString(cx - 1.2 * mm, cy + k * 10 * mm - 1 * mm, str(k).replace('-', '\u2212'))
        c.showPage()
    c.save()

# ---------- Recibo modelo ----------
def recibo():
    t = Table([['AGUAS DEL SABANAL (recibo modelo con datos ficticios)', ''],
               ['Usuario', 'Familia del estudiante'], ['Barrio', 'Palmasoriana, Planeta Rica'],
               ['Cargo fijo mensual', '$12.500'], ['Valor por metro cúbico', '$3.200'], ['Consumo del mes', '15 m³'],
               ['Consumo: 15 × $3.200', '$48.000'], ['TOTAL A PAGAR', '$60.500']], colWidths=[10 * cm, 7 * cm])
    t.setStyle(TableStyle([('SPAN', (0, 0), (1, 0)), ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#0d47a1')),
                           ('TEXTCOLOR', (0, 0), (-1, 0), colors.white), ('FONTNAME', (0, 0), (-1, 0), 'Sans-Bold'),
                           ('FONTNAME', (0, -1), (-1, -1), 'Sans-Bold'), ('TEXTCOLOR', (1, -1), (1, -1), colors.HexColor('#c62828')),
                           ('BOX', (0, 0), (-1, -1), 1.2, colors.HexColor('#0d47a1')), ('LINEBELOW', (0, 1), (-1, -2), 0.4, colors.HexColor('#cccccc')),
                           ('ALIGN', (1, 1), (1, -1), 'RIGHT'), ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
    p = [Paragraph('Sesión 4: Modelar mi entorno', T), Paragraph('Recibo modelo y ejercicios para trabajar sin conexión.', S), datos_estudiante(), Spacer(1, 8),
         t, Spacer(1, 8),
         Paragraph('1. Construyo el modelo', H),
         li('¿Qué parte del cobro es fija? ______________ ¿Qué parte depende del consumo? ______________'),
         li('Escribe la función del recibo: y = __________ x + __________'),
         li('En esta función, ¿qué representa la pendiente m? ____________________________________'),
         li('¿Qué representa el intercepto b? ____________________________________'),
         Paragraph('2. Uso el modelo', H),
         tabla_vacia(['Metros cúbicos (x)', '0', '5', '10', '15', '20', '25'], 1, [3.8 * cm] + [2.2 * cm] * 6, [['Valor (y)', '', '', '', '$60.500', '', '']]),
         Spacer(1, 6),
         li('Si el recibo llegó por $44.500, ¿cuántos metros cúbicos se consumieron? Muestra el procedimiento.'), lineas(3),
         Paragraph('3. El tanque y los planes del celular', H),
         li('Un tanque tiene 100 litros y recibe 20 litros por minuto. Escribe la función y calcula en cuántos minutos llega a 500 litros.'), lineas(3),
         li('Plan A: $15.000 al mes más $200 por minuto. Plan B: $500 por minuto. ¿Con cuántos minutos cuestan lo mismo? ¿Cuál te conviene si hablas 80 minutos?'), lineas(4),
         Paragraph('4. Mi recibo', H),
         Paragraph('Si tu familia lo autoriza, revisa un recibo de agua o de luz de tu casa. Identifica el cargo fijo y el valor por unidad, y escribe su función. No escribas datos personales como direcciones ni números de cuenta.', N), lineas(3)]
    documento('recibo_modelo.pdf', p)

# ---------- Guía del reto ----------
def reto():
    p = [Paragraph('Sesión 5: Reto Recta Viva y portafolio', T), Paragraph('Integración de representaciones. Guía para trabajar sin conexión.', S), datos_estudiante(), Spacer(1, 8),
         caja('Resuelve los 4 niveles en orden. Cada nivel usa una representación distinta de la función lineal: la ecuación, la tabla, la gráfica y el enunciado de un problema.'),
         Paragraph('Nivel 1. Leo la ecuación', H), Paragraph('En la función y = −3x + 7, ¿cuál es la pendiente? ¿Y el intercepto? ¿La recta sube o baja?', N), lineas(2),
         Paragraph('Nivel 2. De la tabla a la ecuación', H),
         tabla_vacia(['x', '0', '1', '2', '3'], 1, [3 * cm] + [3.5 * cm] * 4, [['y', '4', '6', '8', '10']]), Spacer(1, 4),
         Paragraph('Halla la pendiente y escribe la ecuación de la función.', N), lineas(2),
         Paragraph('Nivel 3. De la gráfica al punto', H), Paragraph('Una recta pasa por (0, −2) y tiene pendiente 4. Grafícala en papel milimetrado y halla el punto donde corta el eje x.', N), lineas(2),
         Paragraph('Nivel 4. Problema de Planeta Rica', H),
         Paragraph('Un vendedor de raspados gana $1.500 por cada raspado y paga $20.000 diarios por el hielo y los sabores. Escribe la función de su ganancia diaria y calcula cuántos raspados debe vender para no perder dinero.', N), lineas(3),
         KeepTogether([Paragraph('Producto final: la función lineal en mi casa', H),
                       Paragraph('Elabora una infografía o un video corto. Debe incluir:', N),
                       li('Una situación real de tu casa o tu barrio.'), li('La tabla de valores y la ecuación y = mx + b.'),
                       li('El significado de m y de b en tu situación.'), li('La gráfica con los ejes marcados.')]),
         KeepTogether([Paragraph('Portafolio y autoevaluación', H),
                       Paragraph('¿Qué aprendí de la función lineal? ¿Qué fue lo más difícil y cómo lo superé?', N), lineas(4)])]
    documento('reto_guia.pdf', p)

if __name__ == '__main__':
    os.makedirs(PDF, exist_ok=True)
    guia1(); papel(); recibo(); reto()
    print('PDF generados en', PDF)
