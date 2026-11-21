/** Búsqueda de texto del catálogo: todas las palabras, por comienzo de palabra, en título o descripción. */
import "./env";
import { Express } from "express";
import { crearApp } from "../app";
import { cerrarPruebas, conectarPruebas } from "./conexion";
import { clienteAdmin, crearArticulo, crearGrupoDetalle } from "./factories";
import { SEMILLA } from "./seed";

describe("búsqueda de texto del catálogo", () => {
  let app: Express;
  let api: ReturnType<typeof clienteAdmin>;
  /** Marca única de esta ejecución: todos los artículos la llevan y todas las búsquedas la exigen. */
  const marca = `zq${Date.now().toString(36)}`;
  const ARTICULOS = [
    { titulo: "Cable HDMI 4K 2 metros", descripcion: "para monitor de video" },
    { titulo: "Cámara Sony FX6", descripcion: "cuerpo con batería" },
    { titulo: "Cable de red Cat6", descripcion: "ethernet azul" },
    { titulo: "Monitor TV LG 55", descripcion: "con cable hdmi incluido" },
    { titulo: "Señalador láser", descripcion: "para presentación" },
    { titulo: "Tripié Manfrotto", descripcion: "base para camara" },
    { titulo: "Adaptador HDMI-2.0 a VGA", descripcion: "convertidor" },
  ];

  /** Títulos (sin la marca) que devuelve el catálogo general para un texto, ordenados. */
  const buscar = async (texto: string) => {
    const res = await api.post("/current-inventory/list-catalog-general").send({
      pagination: { current: 1, pageSize: 50 },
      textoBusqueda: `${marca} ${texto}`,
      areasIds: [SEMILLA.areaId],
      bodegaIds: [SEMILLA.bodegaId],
      estados: ["disponible"],
      con_foto: false,
    });
    expect(res.status).toBe(200);
    const titulos = (res.body.results as { producto: { titulo: string } }[]).map((r) => r.producto.titulo.replace(` ${marca}`, ""));
    expect(res.body.pagination.total).toBe(titulos.length);
    return titulos.sort();
  };

  beforeAll(async () => {
    await conectarPruebas();
    app = crearApp();
    api = clienteAdmin(app);
    const grupo = await crearGrupoDetalle(api, 14);
    for (const { titulo, descripcion } of ARTICULOS) {
      await crearArticulo(api, { grupoId: grupo.id, movimientoTipoId: 14, titulo: `${titulo} ${marca}`, descripcion });
    }
  });
  afterAll(cerrarPruebas);

  it("exige todas las palabras, cada una en el título o en la descripción", async () => {
    expect(await buscar("cable hdmi")).toEqual(["Cable HDMI 4K 2 metros", "Monitor TV LG 55"]);
    expect(await buscar("cable monitor")).toEqual(["Cable HDMI 4K 2 metros", "Monitor TV LG 55"]);
    expect(await buscar("cable ethernet")).toEqual(["Cable de red Cat6"]);
    expect(await buscar("cable sony")).toEqual([]);
  });

  it("acepta comienzos de palabra", async () => {
    expect(await buscar("cab hdm")).toEqual(["Cable HDMI 4K 2 metros", "Monitor TV LG 55"]);
    expect(await buscar("manf")).toEqual(["Tripié Manfrotto"]);
  });

  it("no distingue mayúsculas, acentos ni ñ", async () => {
    expect(await buscar("CAMARA")).toEqual(["Cámara Sony FX6", "Tripié Manfrotto"]);
    expect(await buscar("cámara")).toEqual(["Cámara Sony FX6", "Tripié Manfrotto"]);
    expect(await buscar("senalador laser")).toEqual(["Señalador láser"]);
    expect(await buscar("tripie")).toEqual(["Tripié Manfrotto"]);
  });

  it("ignora artículos y preposiciones", async () => {
    expect(await buscar("cable de red")).toEqual(["Cable de red Cat6"]);
    expect(await buscar("base para la camara")).toEqual(["Tripié Manfrotto"]);
  });

  it("encuentra palabras cortas que no caben en el índice FULLTEXT", async () => {
    expect(await buscar("monitor tv")).toEqual(["Monitor TV LG 55"]);
    expect(await buscar("4k")).toEqual(["Cable HDMI 4K 2 metros"]);
    expect(await buscar("fx6")).toEqual(["Cámara Sony FX6"]);
  });

  it("los signos separan palabras y no rompen la consulta", async () => {
    expect(await buscar("HDMI-2.0")).toEqual(["Adaptador HDMI-2.0 a VGA", "Cable HDMI 4K 2 metros", "Monitor TV LG 55"]);
    expect(await buscar("adaptador +(hdmi* \"vga\" ~@<>")).toEqual(["Adaptador HDMI-2.0 a VGA"]);
    expect(await buscar("' OR 1=1 --")).toHaveLength(ARTICULOS.length);
  });

  it("la búsqueda por proyecto usa las mismas reglas", async () => {
    const res = await api.post("/current-inventory/list-catalog-project").send({
      pagination: { current: 1, pageSize: 50 },
      textoBusqueda: `${marca} cab hdm`,
      areasIds: [SEMILLA.areaId],
      bodegaIds: [SEMILLA.bodegaId],
      proyectoId: SEMILLA.proyectoAId,
      movimientosTipoIds: [14],
    });
    expect(res.status).toBe(200);
    const titulos = [...new Set((res.body.results as { producto: { titulo: string } }[]).map((r) => r.producto.titulo.replace(` ${marca}`, "")))].sort();
    expect(titulos).toEqual(["Cable HDMI 4K 2 metros", "Monitor TV LG 55"]);
  });
});
