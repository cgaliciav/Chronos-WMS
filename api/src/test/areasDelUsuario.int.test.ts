/**
 * Las áreas asignadas al usuario son un permiso: no puede crear artículos en un área ajena (dejaría de verlos) y
 * el listado de movimientos de un grupo no las presenta como un filtro de la tabla.
 */
import "./env";
import { Express } from "express";
import { AppDataSource } from "../data-source";
import { crearApp } from "../app";
import { Area } from "../entity/Area";
import { cerrarPruebas, conectarPruebas } from "./conexion";
import { clienteAdmin, crearArticulo, crearGrupoDetalle, nombreUnico } from "./factories";
import { SEMILLA } from "./seed";

describe("áreas asignadas al usuario", () => {
  let app: Express;
  let api: ReturnType<typeof clienteAdmin>;
  /** Área que existe pero que el administrador de pruebas no tiene asignada. */
  let areaAjenaId: number;

  const listar = (grupoId: number, filters?: object) =>
    api.post("/groups/activity-list-by-group").send({ grupoId, pagination: { current: 1, pageSize: 10 }, filters });

  beforeAll(async () => {
    await conectarPruebas();
    app = crearApp();
    api = clienteAdmin(app);
    const area = await AppDataSource.getRepository(Area).save(Object.assign(new Area(), { nombre: nombreUnico("AREA AJENA") }));
    areaAjenaId = area.id;
  });
  afterAll(cerrarPruebas);

  it("no deja dar de alta un artículo en un área que el usuario no tiene asignada", async () => {
    const grupo = await crearGrupoDetalle(api, 14);
    const res = await api.put("/groups/activity-purchase").send({
      cantidad: 1,
      movimientoTipoId: 14,
      proyectoId: SEMILLA.proyectoAId,
      usuariosIds: [SEMILLA.adminId],
      precioUnitario: 10,
      precioTotal: 10,
      bodegaId: SEMILLA.bodegaId,
      titulo: "Artículo en área ajena",
      descripcion: "No debe crearse",
      areaId: areaAjenaId,
      moneda: "MXP",
      productoTipoId: SEMILLA.productoTipoId,
      productoCaracteristicas: [],
      productoPrecioOriginal: 10,
      grupoId: grupo.id,
    });
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/ÁREAS QUE TIENE ASIGNADAS/);
    const listado = await listar(grupo.id);
    expect(listado.body.pagination).toMatchObject({ total: 0, totalItems: 0, fueraDeAlcance: 0 });
  });

  it("no deja mover un artículo a un área ajena", async () => {
    const grupo = await crearGrupoDetalle(api, 14);
    const { movimiento } = await crearArticulo(api, { grupoId: grupo.id, movimientoTipoId: 14 });
    const productoId = movimiento.inventarioActual.producto.id;
    const res = await api.put("/item/edit").send({ productoId, areaId: areaAjenaId, titulo: "Movido", descripcion: "x" });
    expect(res.status).toBe(403);
    const [fila] = await AppDataSource.query("SELECT areaId FROM producto WHERE id = ?", [productoId]);
    expect(fila.areaId).toBe(SEMILLA.areaId);
  });

  it("el listado no cuenta como «filtrados» los artículos de áreas ajenas y dice cuántos quedan fuera", async () => {
    const grupo = await crearGrupoDetalle(api, 14);
    const visible = await crearArticulo(api, { grupoId: grupo.id, movimientoTipoId: 14, titulo: "Visible uno" });
    const oculto = await crearArticulo(api, { grupoId: grupo.id, movimientoTipoId: 14, titulo: "Oculto dos" });
    // Un artículo que ya estaba en un área ajena (p. ej. creado antes de esta regla, o por otro usuario).
    await AppDataSource.query("UPDATE producto SET areaId = ? WHERE id = ?", [areaAjenaId, oculto.movimiento.inventarioActual.producto.id]);

    const sinFiltros = await listar(grupo.id);
    expect(sinFiltros.status).toBe(200);
    expect(sinFiltros.body.results.map((m: { id: number }) => m.id)).toEqual([visible.movimiento.id]);
    // total === totalItems: el front no escribe «filtrados». Lo oculto va aparte.
    expect(sinFiltros.body.pagination).toMatchObject({ total: 1, totalItems: 1, fueraDeAlcance: 1 });
    expect(sinFiltros.body.filtered).toBe(1);

    // Un filtro de columna sí cuenta como filtro.
    const conFiltro = await listar(grupo.id, { "producto.titulo": ["no existe"] });
    expect(conFiltro.body.pagination).toMatchObject({ total: 0, totalItems: 1, fueraDeAlcance: 1 });

    // Pedir por filtro el área ajena no la destapa.
    const pidiendoAjena = await listar(grupo.id, { "area.id": [areaAjenaId] });
    expect(pidiendoAjena.body.results).toEqual([]);
  });
});
