import { NextFunction, Request, Response } from "express";
import { Brackets, Not, SelectQueryBuilder } from "typeorm";
import { AppDataSource } from "../data-source";
import { Grupo } from "../entity/Grupo";
import {
  InventarioActual,
  InventarioDisponible,
} from "../entity/InventarioActual";
import { Movimiento } from "../entity/Movimiento";
import { Producto } from "../entity/Producto";
import { Sesion } from "../entity/Sesion";
import { AppError } from "../helpers/errorClases";
import { andWhereIn, aplicarFiltros, columnaSegura, construirFiltros, direccionSegura } from "../helpers/filtrosTabla";
import { idSeguro, idsSeguros, parametro } from "../helpers/ids";
import CommonController from "./common/Common.Controller";
import GrupoDetalleController from "./GrupoDetalle.Controller";
import InventarioActualController, {
  crearBaseInventarioActual,
  queryBusquedaCatalogo,
  queryBusquedaCodigos,
  queryBusquedaProyecto,
} from "./InventarioActual.Controller";
import MovimientoController from "./Movimiento.Controller";
import MovimientoService from "../services/MovimientoService";
import { exigirProyectoEditable } from "../services/guardasRelacion";
import { MovimientoTipoId as T, TIPOS_ORIGEN, tiposAdmitidosEnListado } from "../entity/common/MovimientoTipoId";
import ProductoController from "./Producto.Controller";
import { autogenerarCodigo, autogenerarCodigos } from "./ProductoClave.Controller";

/** `precio_tipo` 2 = COMPRA ORIGEN: el precio original del artículo (decisión 13). */
const PRECIO_TIPO_COMPRA_ORIGEN = 2;
import { ModoVisibilidad } from "../entity/common/ModoVisibilidad";
import { Alcance, alcanceDe, exigirAreaPermitida, exigirMovimientoVisible, exigirProyectoPermitido, sqlAlcance } from "../services/alcance";

// Filtros de las tablas antd, parametrizados (hallazgos C1/C3). Las llaves traen alias ("grupo.nombre", "proyecto.id").
const condicionesWhereAnd = (filters: any) => construirFiltros(filters, { textuales: /nombre|barras|titulo/, fechas: /fecha/ });

const funcionQueryListado = () => {
  return AppDataSource.getRepository(Grupo)
    .createQueryBuilder("grupo")
    .leftJoinAndSelect("grupo.sesion", "sesion")
    .leftJoinAndSelect("sesion.usuario", "usuario")
    .leftJoin("grupo.movimientos", "movimientos")
    .addSelect("movimientos.id") // <<-- para poder contar cuantos movimientos tiene el grupo en el listado
    .leftJoinAndSelect("grupo.grupoDetalle", "grupoDetalle")
    .leftJoinAndSelect("grupoDetalle.movimientoTipo", "movimientoTipo")
    .leftJoinAndSelect("grupoDetalle.proyecto", "proyecto")
    .leftJoinAndSelect("grupoDetalle.facturaDetalle", "facturaDetalle")
    .leftJoinAndSelect("grupoDetalle.usuarios", "usuarios")
    .leftJoinAndSelect("facturaDetalle.proveedor", "proveedor")
    .leftJoinAndSelect("facturaDetalle.facturaTipo", "facturaTipo");

};


// Antes: `if (key.indexOf("nombre") || key.indexOf("correo"))` trataba CUALQUIER llave como LIKE (hallazgo M23).
const condicionesWhereAndPrestamosActivos = (filters: any) =>
  construirFiltros(filters, { textuales: /nombre|correo|barras|titulo/, fechas: /fecha/ });

const funcionQueryId = (id: number | string) => {
  return (
    AppDataSource.getRepository(Grupo)
      .createQueryBuilder("grupo")
      .leftJoinAndSelect("grupo.sesion", "sesionGrupo")
      .leftJoinAndSelect("sesionGrupo.usuario", "usuarioGrupo")
      .leftJoinAndSelect("grupo.comentarios", "comentarios")
      .leftJoin("grupo.archivos", "archivos")
      .addSelect(["archivos.id"])
      .leftJoinAndSelect("comentarios.sesion", "sesionComentarios")
      .leftJoinAndSelect("sesionComentarios.usuario", "usuario")
      .leftJoinAndSelect("grupo.grupoDetalle", "grupoDetalle")
      .leftJoinAndSelect("grupoDetalle.proyecto", "proyecto")
      .leftJoinAndSelect("grupoDetalle.movimientoTipo", "movimientoTipo")
      .leftJoinAndSelect("grupoDetalle.usuarios", "usuarios")
      .leftJoinAndSelect("grupoDetalle.facturaDetalle", "facturaDetalle")
      .leftJoinAndSelect("facturaDetalle.proveedor", "proveedor")
      .leftJoinAndSelect("facturaDetalle.facturaTipo", "facturaTipo")
      .leftJoinAndSelect("grupoDetalle.inventarioDetalle", "inventarioDetalle")
      .leftJoinAndSelect("inventarioDetalle.bodega", "bodega")
      .where("grupo.id = :id", { id })
      .orderBy("comentarios.id", "DESC")
  );
};

const obtenerMovimientosConOperacionDeGrupo = async (
  grupoId: number | string
) =>
  await AppDataSource.getRepository(Movimiento)
    .createQueryBuilder("movimientos")
    .innerJoinAndSelect("movimientos.grupos", "grupos")
    .leftJoinAndSelect("movimientos.operacion", "operacion")
    .leftJoinAndSelect("operacion.movimientoTipo", "movimientoTipo")
    .leftJoinAndSelect("operacion.proyecto", "proyecto")
    .leftJoinAndSelect("operacion.operacionDetalle", "operacionDetalle")
    .leftJoinAndSelect("operacion.usuarios", "usuarios")
    .where("grupos.id =:grupoId", { grupoId })
    .getMany();

/**
 * Préstamos (y compras, rentas, transferencias) pendientes de regreso (plan 02 fase 3, paso 8):
 *  - Movimientos nuevos: salidas con saldo > 0 en `v_movimiento_saldo`; una fila por salida abierta.
 *  - Inventarios que solo tienen movimientos legados (sin relaciones): heurística anterior, el último movimiento
 *    `activo` de cada producto con el inventario `no-disponible`.
 * Mismos filtros que antes en ambas ramas (proyecto, usuarios de la operación, áreas). `bodegasIds` no se usaba.
 */
const funcionQueryListadoPrestamosPendientes = (
  proyectoId: number | string,
  usuariosIds: (number | string)[],
  areasIds: (number | string)[],
  bodegasIds: (number | string)[],
  alcance?: Alcance
) => {
  const areas = areasIds?.length > 0 ? idsSeguros(areasIds, "areasIds") : undefined;
  const proyecto = proyectoId && proyectoId !== "0" && proyectoId !== 0 ? idSeguro(proyectoId, "proyectoId") : undefined;
  const usuarios = usuariosIds?.length > 0 ? idsSeguros(usuariosIds, "usuariosIds") : undefined;
  const aplicarFiltrosComunes = (qb: SelectQueryBuilder<any>) => {
    if (areas) qb.andWhere("p.areaId IN (:...pp_areasIds)", { pp_areasIds: areas });
    if (proyecto !== undefined) qb.andWhere("o.proyectoId = :pp_proyectoId", { pp_proyectoId: proyecto });
    if (usuarios) {
      qb.andWhere("o.id IN (SELECT ou.operacionId FROM operacion_usuarios_usuario ou WHERE ou.usuarioId IN (:...pp_usuariosIds))", {
        pp_usuariosIds: usuarios,
      });
    }
    return qb;
  };

  const nuevos = aplicarFiltrosComunes(
    AppDataSource
      .createQueryBuilder()
      .select("v.movimientoId")
      .from("v_movimiento_saldo", "v")
      .innerJoin("movimiento", "mv", "mv.id = v.movimientoId")
      .innerJoin("operacion", "o", "o.id = mv.operacionId")
      .innerJoin("inventario_actual", "ia", "ia.id = v.inventarioActualId")
      .innerJoin("producto", "p", "p.id = ia.productoId")
      .where("v.legado = 0")
      .andWhere("v.saldo > 0")
      .andWhere(`v.movimientoTipoId IN (${TIPOS_ORIGEN.join(", ")})`)
  );

  const rankeados = aplicarFiltrosComunes(
    AppDataSource
      .createQueryBuilder()
      .select("m.id", "movimientoId")
      .addSelect("ROW_NUMBER() OVER (PARTITION BY p.id ORDER BY o.fecha DESC)", "rn")
      .from("movimiento", "m")
      .innerJoin("operacion", "o", "o.id = m.operacionId")
      .innerJoin("inventario_actual", "ia", "ia.id = m.inventarioActualId")
      .innerJoin("producto", "p", "p.id = ia.productoId")
      .where("m.estatus = 'activo'")
      .andWhere("ia.disponible = 'no-disponible'")
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM movimiento mn INNER JOIN operacion onn ON onn.id = mn.operacionId
                      WHERE mn.inventarioActualId = ia.id AND mn.legado = 0 AND onn.movimientoTipoId IN (${TIPOS_ORIGEN.join(", ")}))`
      )
  );
  const legados = AppDataSource
    .createQueryBuilder()
    .select("rk.movimientoId")
    .from("(" + rankeados.getQuery() + ")", "rk")
    .where("rk.rn = 1");

  return funcionQueryListadoMovimientos(alcance)
    .where(`(movimiento.id IN (${nuevos.getQuery()}) OR movimiento.id IN (${legados.getQuery()}))`)
    .setParameters({ ...nuevos.getParameters(), ...rankeados.getParameters() });
};

/** Añade `saldoPendiente` (null para movimientos legados) a cada movimiento de un listado. */
const conSaldoPendiente = async (movimientos: Movimiento[]) => {
  if (movimientos.length === 0) return movimientos;
  const filas = await AppDataSource.query(
    "SELECT movimientoId, saldo, legado FROM v_movimiento_saldo WHERE movimientoId IN (?)",
    [movimientos.map((m) => m.id)]
  );
  const saldos = new Map<number, number | null>(filas.map((f: any) => [Number(f.movimientoId), Number(f.legado) === 1 ? null : Number(f.saldo)]));
  return movimientos.map((m) => Object.assign(m, { saldoPendiente: saldos.get(m.id) ?? null }));
};

/**
 * Consulta base de los listados de movimientos. Con un `alcance` restringido (decisión 21) solo devuelve movimientos
 * de artículos visibles: la condición va en el JOIN del inventario para que sobreviva a los `.where()` de cada listado.
 */
const funcionQueryListadoMovimientos = (alcance?: Alcance) => {
  const condicionAlcance = sqlAlcance(alcance, "inventarioActual.id");
  const base = AppDataSource.getRepository(Movimiento)
    .createQueryBuilder("movimiento")
    .leftJoinAndSelect("movimiento.sesion", "sesionMovimiento")
    .leftJoinAndSelect("sesionMovimiento.usuario", "usuario");
  const builder = (
    condicionAlcance === null
      ? base.leftJoinAndSelect("movimiento.inventarioActual", "inventarioActual")
      : base.innerJoinAndSelect("movimiento.inventarioActual", "inventarioActual", condicionAlcance)
  )
    .leftJoinAndSelect("inventarioActual.bodega", "bodega")
    .leftJoinAndSelect("inventarioActual.producto", "producto")
    .leftJoin("producto.archivos", "archivos")
    .addSelect("archivos.id")
    .leftJoinAndSelect("producto.area", "area")
    .leftJoinAndSelect("producto.productoClaves", "productoClaves")
    .leftJoinAndSelect("producto.productoPrecios", "productoPrecios")
    .leftJoinAndSelect("productoPrecios.precioTipo", "precioTipo")
    .leftJoin("movimiento.grupos", "grupo")
    .addSelect(["grupo.id", "grupo.nombre"])
    .leftJoinAndSelect("grupo.comentarios", "gruposComentarios")
    .leftJoinAndSelect("movimiento.operacion", "operacion")
    .leftJoinAndSelect("operacion.movimientoTipo", "movimientoTipo")
    .leftJoinAndSelect("operacion.proyecto", "proyecto")
    .leftJoinAndSelect("operacion.usuarios", "operacionUsuarios")
    .leftJoinAndSelect("operacion.comentarios", "operacionComentarios")
    .leftJoinAndSelect("grupo.grupoDetalle", "grupoDetalle")
    .leftJoinAndSelect("grupoDetalle.facturaDetalle", "facturaDetalle")
    .leftJoinAndSelect("facturaDetalle.facturaTipo", "facturaTipo")
    .leftJoinAndSelect("facturaDetalle.proveedor", "proveedor")


  return builder;
};

async function crearNuevoGrupoConMovimientosDeMovimientos(
  nombreNuevoGrupo: string,
  movimientosOrigen: Movimiento[],
  sesionId: number
) {
  const sesion = await AppDataSource.getRepository(Sesion).findOneByOrFail({ id: sesionId });
  const nuevoGrupo = new Grupo();
  nuevoGrupo.nombre = nombreNuevoGrupo;
  nuevoGrupo.sesion = sesion;
  nuevoGrupo.sesionId = sesionId;
  nuevoGrupo.movimientos = await AppDataSource.getRepository(Movimiento).save(
    movimientosOrigen.map((mov) => {
      const nuevoMov = new Movimiento();
      nuevoMov.cantidad = mov.cantidad;
      nuevoMov.inventarioActual = mov.inventarioActual;
      nuevoMov.sesion = sesion;
      nuevoMov.sesionId = sesionId;
      return nuevoMov;
    })
  );
  await AppDataSource.getRepository(Grupo).save(nuevoGrupo);
  return {
    id: nuevoGrupo.id,
    nombre: nuevoGrupo.nombre,
    fecha: nuevoGrupo.fecha,
  };
}

async function crearNuevoGrupoConMovimientosDeInventariosActual(
  nombreNuevoGrupo: string,
  inventariosActual: InventarioActual[],
  sesionId: number
) {
  const sesion = await AppDataSource.getRepository(Sesion).findOneByOrFail({ id: sesionId });
  const nuevoGrupo = new Grupo();
  nuevoGrupo.nombre = nombreNuevoGrupo;
  nuevoGrupo.sesion = sesion;
  nuevoGrupo.sesionId = sesionId;
  nuevoGrupo.movimientos = await AppDataSource.getRepository(Movimiento).save(
    inventariosActual.map((inv) => {
      const nuevoMov = new Movimiento();
      nuevoMov.cantidad = inv.cantidad;
      nuevoMov.inventarioActual = inv;
      nuevoMov.sesion = sesion;
      nuevoMov.sesionId = sesionId;
      return nuevoMov;
    })
  );
  await AppDataSource.getRepository(Grupo).save(nuevoGrupo);
  return {
    id: nuevoGrupo.id,
    nombre: nuevoGrupo.nombre,
    fecha: nuevoGrupo.fecha,
  };
}

class GrupoController {
  static quitar = async (grupo: Grupo | null | undefined, sesionId: number) => {
    if (grupo == null) throw new AppError("Grupo no definido");
    grupo.sesionId = sesionId;
    const grupoRemovido = await AppDataSource.getRepository(Grupo).remove(grupo);

    await GrupoDetalleController.quitar(grupo.grupoDetalle, sesionId);

    return grupoRemovido;
  };

  // ** listaTabla
  static listaTabla = (req: Request, res: Response, next: NextFunction) => {
    CommonController.listaTablaQry(
      req.body,
      funcionQueryListado,
      condicionesWhereAnd
    )
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  static listaTablaPorListado = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { movimientoTipoId, ...body } = req.body;

    let fnQuery: () => SelectQueryBuilder<any>;

    // En modo PRODUCCIÓN EXCLUSIVA (decisión 21) solo se listan los listados de las producciones del usuario.
    const alcance = alcanceDe(res.locals);
    const soloSusProyectos = (qb: SelectQueryBuilder<any>) =>
      alcance.modo !== ModoVisibilidad.PRODUCCION
        ? qb
        : alcance.proyectos.length === 0
          ? qb.andWhere("1=0")
          : qb.andWhere("proyecto.id IN (:...proyectosAlcance)", { proyectosAlcance: alcance.proyectos });

    if (movimientoTipoId !== undefined) {
      // Uno o varios tipos: los listados de bajas piden [13, 16, 5] (justificadas, injustificadas y BAJA* antiguos).
      const tipos = idsSeguros(Array.isArray(movimientoTipoId) ? movimientoTipoId : [movimientoTipoId], "movimientoTipoId");
      fnQuery = () => soloSusProyectos(funcionQueryListado().where("movimientoTipo.id IN (:...tiposListado)", { tiposListado: tipos }));
    } else {
      fnQuery = () => soloSusProyectos(funcionQueryListado().where("grupoDetalle.id is NULL"));
    }
    CommonController.listaTablaQryAnd(body, fnQuery, condicionesWhereAnd)
      .then((respuesta) => {
        const { results, filtered, pagination } = respuesta;
        const resultadosAjustados = results.map((resultado) => {
          const { movimientos, ...restoResultado } = resultado;
          const movimientosTotales = resultado.movimientos.length;
          return {
            movimientosTotales,
            ...restoResultado,
          };
        });
        res.json({
          results: resultadosAjustados,
          filtered,
          pagination,
        });
      })
      .catch((error) => next(error));
  };


  static obtenerId = (req: Request, res: Response, next: NextFunction) => {

    const id = parametro(req, "id");

    CommonController.obtenerIdQuery(funcionQueryId(id))
      .then((registro) => {
        res.json(registro);
      })
      .catch((error) => next(error));
  };

  static listaTablaMovimientosPorProyecto = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    //el Id de grupo debe venir en los filters....
    const {
      proyectoId,
      movimientoTipoId,
      usuariosIds,
      areasIds,
      bodegasIds,
      ...body
    } = req.body;
    CommonController.listaTablaQryAnd(
      body,
      () => {
        const tiposMovimineto = Array.isArray(movimientoTipoId)
          ? movimientoTipoId
          : [movimientoTipoId];
        const result = funcionQueryListadoMovimientos(alcanceDe(res.locals)).where(
          "proyecto.id=:proyectoId and movimientoTipo.id IN (:...tiposMovimineto)",
          { proyectoId: idSeguro(proyectoId, "proyectoId"), tiposMovimineto: idsSeguros(tiposMovimineto, "movimientoTipoId") }
        );
        if (usuariosIds?.length > 0) {
          const ids = idsSeguros(usuariosIds, "usuariosIds");
          result.andWhere(
            new Brackets((qb) =>
              qb.where("operacionUsuarios.id in (:...usuariosIds)", { usuariosIds: ids }).orWhere("usuario.id in (:...usuariosIds)")
            )
          );
        }
        if (areasIds?.length > 0) andWhereIn(result, "area.id", idsSeguros(areasIds, "areasIds"), "areasIds");
        if (bodegasIds?.length > 0) andWhereIn(result, "bodega.id", idsSeguros(bodegasIds, "bodegasIds"), "bodegasIds");
        return result;
      },
      condicionesWhereAnd
    )
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  //** Tabla de Movimientos por Grupo */
  static listaTablaMovimientosPorGrupo = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    //el Id de grupo debe venir en los filters....
    const { grupoId, ...body } = req.body;
    const { usuarioBodegas = [], usuarioAreas = [] } = res.locals as { usuarioBodegas?: number[]; usuarioAreas?: number[] };
    const delGrupo = () => funcionQueryListadoMovimientos(alcanceDe(res.locals)).where("grupo.id=:grupoId", { grupoId });
    // Las áreas y almacenes del usuario son permisos, no filtros de la tabla: van en la consulta base para que el
    // total no los cuente como «filtrados» (antes se metían en `filters` y el pie decía «1 filtrados (2 totales)»
    // sin que hubiera filtro que quitar). Sin áreas o almacenes asignados no se restringe, como antes.
    const visibles = () => {
      const qry = delGrupo();
      if (usuarioAreas.length > 0) qry.andWhere("area.id IN (:...areasUsuario)", { areasUsuario: usuarioAreas });
      if (usuarioBodegas.length > 0) qry.andWhere("bodega.id IN (:...bodegasUsuario)", { bodegasUsuario: usuarioBodegas });
      return qry;
    };
    const hayRestriccion = usuarioAreas.length > 0 || usuarioBodegas.length > 0;

    Promise.all([
      CommonController.listaTablaQryAnd(body, visibles, condicionesWhereAnd),
      hayRestriccion ? delGrupo().getCount() : Promise.resolve(null),
    ])
      .then(([respuesta, enElListado]) => {
        // Cuántos registros del listado no ve el usuario por su área o almacén: el front lo avisa aparte.
        const fueraDeAlcance = enElListado === null ? 0 : Math.max(0, enElListado - respuesta.pagination.totalItems);
        res.json({ ...respuesta, pagination: { ...respuesta.pagination, fueraDeAlcance } });
      })
      .catch((error) => next(error));
  };

  // ** pendientes activos... debería funcionar tambien para rentas externas
  static listaTablaPendientesActivos = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      proyectoId,
      usuariosIds,
      areasIds,
      bodegasIds,
      sortField,
      sortOrder,
      pagination,
      filters,
    } = req.body;

    const page = pagination?.current ? pagination.current : 1;
    const pageSize = pagination?.pageSize ?? 10;
    const starts = pageSize * page - pageSize;

    try {
      const campoOrden = columnaSegura(sortField, "movimiento.id");
      const direccion = direccionSegura(sortOrder);

      const qryC = funcionQueryListadoPrestamosPendientes(
        proyectoId,
        usuariosIds,
        areasIds,
        bodegasIds,
        alcanceDe(res.locals)
      );


      const conteoTotal = await qryC.getCount();
      const qry = funcionQueryListadoPrestamosPendientes(
        proyectoId,
        usuariosIds,
        areasIds,
        bodegasIds,
        alcanceDe(res.locals)
      );

      const condicionesWhere = condicionesWhereAndPrestamosActivos(filters);
      if (condicionesWhere.sql.length > 0) {
        qry.andWhere(condicionesWhere.sql, condicionesWhere.parametros);
      }
      const filtered = condicionesWhere.sql.length > 0 ? await qry.getCount() : conteoTotal; // sin filtros sería el mismo COUNT
      const qryResult = await conSaldoPendiente(
        await qry.orderBy(campoOrden, direccion).skip(starts).take(pageSize).getMany()
      );

      res.json({
        results: qryResult,
        filtered, // antes el total sin filtrar (M14)
        pagination: {
          current: page,
          pageSize,
          total: filtered,
          totalItems: conteoTotal,
        },
      });
    } catch (error) {
      next(error);
    }
  };

  // ** crear lista de movimientos a partir de otro grupo
  static nuevoListadoDeGrupo = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    //el id de grupo debe venir en filters
    const { nombreNuevoGrupo, filters } = req.body;

    const { jwtPayload } = res.locals;

    try {
      const qry = funcionQueryListadoMovimientos(alcanceDe(res.locals));
      aplicarFiltros(qry, condicionesWhereAndPrestamosActivos(filters));
      const qryResult = await qry.getMany();

      res.json(
        await crearNuevoGrupoConMovimientosDeMovimientos(
          nombreNuevoGrupo,
          qryResult,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // **
  static nuevoListadoDeCatalogoGeneral = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      nombreNuevoGrupo,
      ...body
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const qryResult = await queryBusquedaCatalogo(body, alcanceDe(res.locals)).getMany();

      res.json(
        await crearNuevoGrupoConMovimientosDeInventariosActual(
          nombreNuevoGrupo,
          qryResult,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // **
  static nuevoListadoDeCatalogoCodigo = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      nombreNuevoGrupo,
      ...body
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const qryResult = await queryBusquedaCodigos(body, alcanceDe(res.locals)).getMany();

      res.json(
        await crearNuevoGrupoConMovimientosDeInventariosActual(
          nombreNuevoGrupo,
          qryResult,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // **
  static nuevoListadoDeCatalogoBajas = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      nombreNuevoGrupo,
      ...body
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const qryResult = await queryBusquedaCatalogo({
        ...body,
        estados: [InventarioDisponible.BAJA],
      }, alcanceDe(res.locals)).getMany();

      res.json(
        await crearNuevoGrupoConMovimientosDeInventariosActual(
          nombreNuevoGrupo,
          qryResult,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // **
  static nuevoListadoDeCatalogoProyectos = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      nombreNuevoGrupo,
      ...body
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const qryResult = await queryBusquedaProyecto(body, alcanceDe(res.locals)).getMany();

      res.json(
        await crearNuevoGrupoConMovimientosDeInventariosActual(
          nombreNuevoGrupo,
          qryResult,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // Pendiente (responde 501): nuevoListadoDeCatalogoFacturas
  // **
  static nuevoListadoDeCatalogoFacturas = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    next(new AppError("Funcion no implementada", 501));
  };

  // **

  static nuevoListadoDePendientesActivos = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      proyectoId,
      usuariosIds,
      areasIds,
      bodegasIds,
      filters,
      nombreNuevoGrupo,
    } = req.body;
    const { jwtPayload } = res.locals;

    try {
      const qry = funcionQueryListadoPrestamosPendientes(
        proyectoId,
        usuariosIds,
        areasIds,
        bodegasIds,
        alcanceDe(res.locals)
      );

      aplicarFiltros(qry, condicionesWhereAndPrestamosActivos(filters));
      const qryResult = await qry.getMany();

      res.json(
        await crearNuevoGrupoConMovimientosDeMovimientos(
          nombreNuevoGrupo,
          qryResult,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // **
  // Pendiente (responde 501): nuevoListadoDeReporteUso
  static nuevoListadoDeReporteUso = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    // Sin implementar: antes el manejador estaba vacío y la petición se quedaba colgada (fase 5, rutas.int.test.ts).
    next(new AppError("Funcion no implementada", 501));
  };

  // **
  // Pendiente (responde 501): nuevoListadoDeReporteMovimiento
  static nuevoListadoDeReporteMovimiento = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    next(new AppError("Funcion no implementada", 501)); // antes: manejador vacío, petición colgada
  };

  // ** nuevo
  static nuevo = async (req: Request, res: Response, next: NextFunction) => {
    const { jwtPayload } = res.locals;
    const grupo = new Grupo();
    grupo.sesion = await AppDataSource.getRepository(Sesion).findOneByOrFail({ id: jwtPayload.si });
    CommonController.nuevo(AppDataSource.getRepository(Grupo), grupo, req.body, jwtPayload.si)
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  // ** nuevoConTipoMovimiento
  static nuevoConDetalle = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { proyectoId, movimientoTipoId, usuariosIds, ...body } = req.body;
    const { jwtPayload } = res.locals;

    try {
      const grupo = new Grupo();
      grupo.grupoDetalle = await GrupoDetalleController.guardar(
        proyectoId,
        movimientoTipoId,
        usuariosIds,
        jwtPayload.si
      );
      grupo.sesion = await AppDataSource.getRepository(Sesion).findOneByOrFail({ id: jwtPayload.si });
      res.json(
        await CommonController.nuevo(
          AppDataSource.getRepository(Grupo),
          grupo,
          body,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // ** nuevoCompra (factura)  -- esto tarda mucho???
  static nuevoConCompra = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      proyectoId,
      movimientoTipoId,
      usuariosIds,
      numero,
      fechaEmision,
      total,
      impuestos,
      montoIngresado,
      proveedorId,
      facturaTipoId,
      ...body
    } = req.body;
    const { jwtPayload } = res.locals;

    try {
      const grupo = new Grupo();
      grupo.sesion = await AppDataSource.getRepository(Sesion).findOneByOrFail({ id: jwtPayload.si });
      grupo.grupoDetalle = await GrupoDetalleController.guardarFactura(
        proyectoId,
        movimientoTipoId,
        usuariosIds,
        numero,
        fechaEmision,
        total,
        impuestos,
        montoIngresado,
        proveedorId,
        facturaTipoId,
        jwtPayload.si
      );
      res.json(
        await CommonController.nuevo(
          AppDataSource.getRepository(Grupo),
          grupo,
          body,
          jwtPayload.si
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // ** eliminar  --> solo si no tiene nada
  static borrar = async (req: Request, res: Response, next: NextFunction) => {
    const { grupoId } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const movimientosGrupo = await AppDataSource.getRepository(Movimiento)
        .createQueryBuilder("movimiento")
        .leftJoin("movimiento.grupos", "grupos")
        .where("grupos.id=:grupoId", { grupoId })
        .getCount();

      if (movimientosGrupo > 0) {
        throw new AppError("El grupo NO esta vacio, no se puede eliminar", 401);
      }

      const grupo = await funcionQueryId(grupoId).getOne();
      await GrupoController.quitar(grupo, jwtPayload.si);

      res.json();
    } catch (error) {
      next(error);
    }
  };

  //  **editar
  static editar = (req: Request, res: Response, next: NextFunction) => {
    const { jwtPayload } = res.locals;
    CommonController.editar(AppDataSource.getRepository(Grupo), req.body, jwtPayload.si)
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  // ** editarConCompra
  static editarConCompra = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      grupoId,
      proyectoId,
      usuariosIds,
      numero,
      fechaEmision,
      total,
      impuestos,
      montoIngresado,
      proveedorId,
      facturaTipoId,
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const grupo = await funcionQueryId(grupoId).getOne();
      if (grupo == null) throw new AppError("Grupo ID no encontrado");
      await exigirProyectoEditable({ grupoId }, proyectoId); // antes de modificar nada (plan 02 fase 3)
      await CommonController.editar(
        AppDataSource.getRepository(Grupo),
        { nombre: numero, id: grupoId },
        jwtPayload.si
      );

      await GrupoDetalleController.editarFactura(
        grupo.grupoDetalle,
        proyectoId,
        usuariosIds,
        numero,
        fechaEmision,
        total,
        impuestos,
        montoIngresado,
        proveedorId,
        facturaTipoId,
        jwtPayload.si
      );

      for (const mov of (await obtenerMovimientosConOperacionDeGrupo(grupoId)).filter((m) => m.operacion)) {
        await MovimientoController.editarOperacion(mov, T.COMPRA, proyectoId, usuariosIds, jwtPayload.si);
      }

      res.json();
    } catch (error) {
      next(error);
    }
  };

  // **
  static editarConDetalle = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { grupoId, proyectoId, usuariosIds, movimientoTipoId } = req.body;
    const { jwtPayload } = res.locals;
    try {
      const grupo = await funcionQueryId(grupoId).getOne();
      if (grupo == null) throw new AppError("Grupo ID no encontrado");
      await exigirProyectoEditable({ grupoId }, proyectoId); // antes de modificar nada (plan 02 fase 3)

      // Todas las líneas son del tipo del listado (decisión 11). Se valida ANTES de modificar nada: el tipo solo
      // puede cambiar entre BAJA JUSTIFICADA (13) e INJUSTIFICADA (16), o seguir igual.
      const nuevoTipo = Number(movimientoTipoId);
      const movimientos = (await obtenerMovimientosConOperacionDeGrupo(grupoId)).filter((m) => m.operacion); // las líneas sin operación no tienen tipo
      const intercambiables = [T.BAJA_JUSTIFICADA, T.BAJA_INJUSTIFICADA];
      for (const mov of movimientos) {
        const actual = Number(mov.operacion.movimientoTipo.id);
        const admitido = tiposAdmitidosEnListado(nuevoTipo).includes(actual) || (intercambiables.includes(actual) && intercambiables.includes(nuevoTipo));
        if (!admitido) {
          throw new AppError("No se puede cambiar el tipo de un listado que ya tiene movimientos (solo entre baja justificada e injustificada)", 400);
        }
      }

      await GrupoDetalleController.editar(
        grupo.grupoDetalle,
        proyectoId,
        movimientoTipoId,
        usuariosIds,
        jwtPayload.si
      );

      for (const mov of movimientos) {
        // Listado antiguo de BAJA* (5): cada línea conserva su tipo (13 o 16); solo cambian proyecto y responsables.
        const tipoLinea = nuevoTipo === T.BAJA_LEGADO ? mov.operacion.movimientoTipo.id : nuevoTipo;
        await MovimientoController.editarOperacion(mov, tipoLinea, proyectoId, usuariosIds, jwtPayload.si);
      }

      res.json();
    } catch (error) {
      next(error);
    }
  };

  // ** habilitar
  static habilitar = (req: Request, res: Response, next: NextFunction) => {
    const { jwtPayload } = res.locals;
    const id = parametro(req, "id");
    CommonController.habilitar(AppDataSource.getRepository(Grupo), id, jwtPayload.si)
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  // ** deshabilitar
  static deshabilitar = (req: Request, res: Response, next: NextFunction) => {
    const { jwtPayload } = res.locals;
    const id = parametro(req, "id");
    CommonController.deshabilitar(AppDataSource.getRepository(Grupo), id, jwtPayload.si)
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  // ** finalizar
  static finalizar = (req: Request, res: Response, next: NextFunction) => {
    const { jwtPayload } = res.locals;
    const id = parametro(req, "id");
    CommonController.finalizar(AppDataSource.getRepository(Grupo), id, jwtPayload.si)
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };
  // ** AGREGAR COMENTARIO
  static agregarComentario = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { jwtPayload } = res.locals;
    const { id, comentario } = req.body;
    CommonController.agregarComentario(
      AppDataSource.getRepository(Grupo),
      id,
      jwtPayload.si,
      comentario
    )
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  // ** QUITAR COMENTARIO
  static quitarComentario = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { jwtPayload } = res.locals;
    const { id, idComentario } = req.body;
    CommonController.quitarComentario(
      AppDataSource.getRepository(Grupo),
      id,
      jwtPayload.si,
      idComentario
    )
      .then((respuesta) => {
        res.json(respuesta);
      })
      .catch((error) => next(error));
  };

  // ** agregarArchivo
  static agregarArchivo = async (
    req: any,
    res: Response,
    next: NextFunction
  ) => {
    const { file } = req;
    const { id } = req.body;
    const { jwtPayload } = res.locals;
    try {
      res.json(
        await CommonController.agregarArchivo(
          AppDataSource.getRepository(Grupo),
          id,
          jwtPayload.si,
          file
        )
      );
    } catch (error) {
      next(error);
    }
  };

  // ** quitarArchivo
  static quitarArchivo = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { id, archivoId } = req.body;
    const { jwtPayload } = res.locals;
    try {
      await CommonController.quitarArchivo(
        AppDataSource.getRepository(Grupo),
        id,
        jwtPayload.si,
        archivoId
      );
      res.json();
    } catch (error) {
      next(error);
    }
  };

  // ** agregarMovimiento
  static agregarMovimiento = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      codigo,
      cantidad,
      movimientoTipoId,
      proyectoId,
      usuariosIds,
      grupoId,
      relaciones,
      strict,
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      // Alcance (decisión 21): un artículo que el usuario no ve responde como si no existiera, y en modo producción
      // solo se opera a nombre de las producciones asignadas.
      const alcance = alcanceDe(res.locals);
      const inventarioActual =
        await InventarioActualController.obtenerInventarioActualDeCodigo(
          codigo,
          alcance
        );
      if (movimientoTipoId !== undefined && movimientoTipoId !== null) exigirProyectoPermitido(alcance, proyectoId);
      let movimiento: Movimiento;
      if (MovimientoService.esTipoDeTransformacion(movimientoTipoId)) {
        throw new AppError("Las transformaciones se registran desde su propia pantalla", 400);
      }
      if (movimientoTipoId === undefined || movimientoTipoId === null) {
        // Línea de listado sin operación: no afecta al inventario.
        movimiento = await MovimientoController.guardar(
          cantidad,
          inventarioActual,
          jwtPayload.si
        );
        await AppDataSource.getRepository(Grupo).findOneOrFail({ where: { id: idSeguro(grupoId, "grupoId") },  select: { id: true }, loadEagerRelations: false });
        await AppDataSource.createQueryBuilder().relation(Grupo, "movimientos").of(grupoId).add(movimiento.id);
      } else if (MovimientoService.esTipoDeEntrada(movimientoTipoId)) {
        throw new AppError(
          "No se pueden realizar operaciones de creacion de artículos en este listado",
          400
        );
      } else {
        // Transaccional: inventario, histórico, operación, movimiento, relaciones y grupo (plan 02 fase 3).
        movimiento = await MovimientoService.registrarOperacion({
          tipo: movimientoTipoId,
          cantidad,
          inventarioActualId: inventarioActual.id,
          proyectoId,
          usuariosIds,
          sesionId: jwtPayload.si,
          grupoId,
          relaciones,
          strict,
        });
      }
      res.json(movimiento);
    } catch (error) {
      next(error);
    }
  };

  // **
  static agregarMovimientoCompra = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const {
      cantidad,
      movimientoTipoId,
      proyectoId,
      usuariosIds,
      precioUnitario,
      precioTotal,
      bodegaId,
      titulo,
      descripcion,
      areaId,
      moneda,
      productoTipoId,
      productoCaracteristicas,
      productoPrecioOriginal,
      productoCodigos,
      grupoId,
    } = req.body;
    const { jwtPayload } = res.locals;
    try {
      // Se valida el tipo ANTES de crear nada (antes quedaban productos huérfanos con un tipo inválido).
      if (!MovimientoService.esTipoDeEntrada(movimientoTipoId) || MovimientoService.esTipoDeTransformacion(movimientoTipoId)) {
        throw new AppError("Tipo de movimiento inválido", 400);
      }
      exigirProyectoPermitido(alcanceDe(res.locals), proyectoId);
      exigirAreaPermitida(res.locals.usuarioAreas, areaId);
      const codigos = productoCodigos ?? [await autogenerarCodigo()];
      // Producto, inventario y primera operación en UNA transacción (hallazgos C7 y M10).
      const movimiento = await MovimientoService.enTransaccion(async (manager) => {
        // El inventario nace en 0/0: el efecto de la compra/alta suma la cantidad una sola vez (hallazgo H21).
        const inventarioActual = await crearBaseInventarioActual(0, bodegaId, jwtPayload.si);
        inventarioActual.producto = await ProductoController.guardar(
          titulo,
          descripcion,
          areaId,
          productoTipoId,
          productoCaracteristicas,
          productoPrecioOriginal,
          codigos,
          jwtPayload.si,
          moneda,
          manager
        );
        const inventarioActualGuardado = await manager.save(inventarioActual);
        return MovimientoService.registrarOperacion(
          {
            tipo: movimientoTipoId,
            cantidad,
            inventarioActualId: inventarioActualGuardado.id,
            proyectoId,
            usuariosIds,
            sesionId: jwtPayload.si,
            grupoId,
            compra: Number(movimientoTipoId) === T.COMPRA ? { precioUnitario, precioTotal, moneda } : undefined,
          },
          manager
        );
      });
      res.json(movimiento);
    } catch (error) {
      next(error);
    }
  };

  /**
   * PUT /groups/activity-transform (decisión 20). `cantidad` unidades del artículo, que tiene la producción, se
   * transforman en uno o más productos nuevos. En UNA transacción: TRANSFORMACIÓN (18) sobre el original (descuenta del
   * pendiente de la producción), y por cada producto nuevo su alta (producto + inventario), su ALTA POR TRANSFORMACIÓN
   * (19, queda a cargo de la producción como una compra) y la relación `transformacion` con el original.
   */
  static transformar = async (req: Request, res: Response, next: NextFunction) => {
    const { codigo, cantidad, proyectoId, usuariosIds, grupoId, productos } = req.body as {
      codigo: string; cantidad: number; proyectoId: number; usuariosIds?: number[] | null; grupoId: number;
      productos: { titulo: string; descripcion: string; cantidad: number; productoTipoId?: number; areaId?: number; precio?: number | null }[];
    };
    const { jwtPayload } = res.locals;
    try {
      const alcance = alcanceDe(res.locals);
      const original = await InventarioActualController.obtenerInventarioActualDeCodigo(codigo, alcance);
      exigirProyectoPermitido(alcance, proyectoId);
      // Lo que no se indique de cada producto nuevo se hereda del original.
      const [base] = await AppDataSource.query(
        `SELECT p.id AS productoId, p.areaId, p.productoTipoId, ia.bodegaId
           FROM inventario_actual ia INNER JOIN producto p ON p.id = ia.productoId WHERE ia.id = ?`,
        [original.id]
      );
      // El área del original siempre se puede heredar; una distinta debe ser de las asignadas al usuario.
      for (const nuevo of productos) {
        if (nuevo.areaId !== undefined && nuevo.areaId !== null && Number(nuevo.areaId) !== Number(base.areaId)) {
          exigirAreaPermitida(res.locals.usuarioAreas, nuevo.areaId);
        }
      }
      const productoOriginal = await AppDataSource.getRepository(Producto).findOne({
        where: { id: Number(base.productoId) },
        relations: { productoPrecios: { precioTipo: true } },
        loadEagerRelations: false,
      });
      const precioOriginal = (productoOriginal?.productoPrecios ?? []).find((pp) => pp.precioTipo?.id === PRECIO_TIPO_COMPRA_ORIGEN);
      const moneda = precioOriginal?.moneda ?? "MXP";
      const codigos = await autogenerarCodigos(productos.length);

      const resultado = await MovimientoService.enTransaccion(async (manager) => {
        // Primero el original: su bloqueo serializa dos transformaciones simultáneas del mismo artículo.
        const origen = await MovimientoService.registrarOperacion(
          { tipo: T.TRANSFORMACION, cantidad, inventarioActualId: original.id, proyectoId, usuariosIds, sesionId: jwtPayload.si, grupoId },
          manager
        );
        const derivados: Movimiento[] = [];
        for (const [i, nuevo] of productos.entries()) {
          const inventarioActual = await crearBaseInventarioActual(0, base.bodegaId, jwtPayload.si);
          inventarioActual.producto = await ProductoController.guardar(
            nuevo.titulo,
            nuevo.descripcion,
            nuevo.areaId ?? base.areaId,
            nuevo.productoTipoId ?? base.productoTipoId,
            [],
            nuevo.precio ?? Number(precioOriginal?.precio ?? 0),
            [codigos[i]],
            jwtPayload.si,
            moneda,
            manager
          );
          const inventarioGuardado = await manager.save(inventarioActual);
          const alta = await MovimientoService.registrarOperacion(
            { tipo: T.ALTA_POR_TRANSFORMACION, cantidad: nuevo.cantidad, inventarioActualId: inventarioGuardado.id, proyectoId, usuariosIds, sesionId: jwtPayload.si, grupoId },
            manager
          );
          await MovimientoService.relacionarTransformacion(manager, origen.id, alta.id, nuevo.cantidad, jwtPayload.si);
          derivados.push(alta);
        }
        return { origen, derivados };
      });
      res.json(resultado);
    } catch (error) {
      next(error);
    }
  };

  // ** agregarOperacionAMovimiento
  static agregarOperacionAMovimiento = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { movimientoId, movimientoTipoId, proyectoId, usuariosIds, relaciones, strict } =
      req.body;
    const { jwtPayload } = res.locals;
    try {
      // LA SESION DEL MOVIMIENTO DEBE SER LA DEL ULTIMO QUE LA MODIFICA.
      // El grupo se queda con la sesion de quien lo creó. cada Movimiento
      if (MovimientoService.esTipoDeEntrada(movimientoTipoId) || MovimientoService.esTipoDeTransformacion(movimientoTipoId)) {
        throw new AppError("No se pueden realizar operaciones de creacion de artículos en este listado", 400);
      }
      const alcance = alcanceDe(res.locals);
      await exigirMovimientoVisible(alcance, movimientoId);
      exigirProyectoPermitido(alcance, proyectoId);
      const movimiento = await AppDataSource.getRepository(Movimiento).findOneOrFail({ where: { id: idSeguro(movimientoId, "movimientoId") },  loadEagerRelations: false, relations: { inventarioActual: true } });
      res.json(
        await MovimientoService.registrarOperacion({
          tipo: movimientoTipoId,
          cantidad: movimiento.cantidad,
          inventarioActualId: movimiento.inventarioActual.id,
          movimientoId: movimiento.id,
          proyectoId,
          usuariosIds,
          sesionId: jwtPayload.si,
          relaciones,
          strict,
        })
      );
    } catch (error) {
      next(error);
    }
  };

  /**
   * `PUT /groups/rename` `{ grupoId, nombre }`: cambia el nombre de un listado (decisión 24, solo administradores).
   * En una compra el nombre es el número de la factura, que se cambia a la par. 409 si otro listado ya se llama así.
   */
  static renombrar = async (req: Request, res: Response, next: NextFunction) => {
    const { grupoId, nombre } = req.body;
    try {
      const repo = AppDataSource.getRepository(Grupo);
      const grupo = await repo.findOne({ where: { id: idSeguro(grupoId, "grupoId") }, relations: { grupoDetalle: { facturaDetalle: true } } });
      if (grupo == null) throw new AppError("No existe el listado", 404);
      if (await repo.existsBy({ nombre, id: Not(grupo.id) })) throw new AppError("YA EXISTE UN LISTADO CON ESE NOMBRE", 409);
      const factura = grupo.grupoDetalle?.facturaDetalle;
      if (factura && nombre.length > 40) throw new AppError("El número de factura no puede tener más de 40 caracteres", 400);
      await AppDataSource.transaction(async (manager) => {
        grupo.nombre = nombre;
        grupo.sesionId = res.locals.jwtPayload.si;
        await manager.save(grupo);
        if (factura) {
          factura.numero = nombre;
          factura.sesionId = res.locals.jwtPayload.si;
          await manager.save(factura);
        }
      });
      res.json({ id: grupo.id, nombre });
    } catch (error) {
      next(error);
    }
  };

  /**
   * `PUT /groups/activity-move` `{ movimientoId, grupoOrigenId, grupoDestinoId }`: mueve un movimiento a otro listado
   * del mismo tipo (decisión 25, solo administradores). La operación toma el proyecto y los responsables del destino.
   */
  static moverMovimiento = async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await MovimientoService.mover({ ...req.body, sesionId: res.locals.jwtPayload.si }));
    } catch (error) {
      next(error);
    }
  };

  /**
   * `POST /groups/list-by-supplier-antd` `{ proveedorId, proyectoId?, …tabla }`: artículos comprados a un proveedor
   * (líneas de sus facturas), opcionalmente de un solo proyecto. Misma forma que `list-by-project-antd`.
   */
  static listaTablaMovimientosPorProveedor = (req: Request, res: Response, next: NextFunction) => {
    const { proveedorId, proyectoId, ...body } = req.body;
    CommonController.listaTablaQryAnd(
      body,
      () => {
        const consulta = funcionQueryListadoMovimientos(alcanceDe(res.locals)).where(
          "proveedor.id = :proveedorId AND movimientoTipo.id IN (:...tiposCompra)",
          { proveedorId: idSeguro(proveedorId, "proveedorId"), tiposCompra: [T.COMPRA, T.COMPRA_LEGADO] }
        );
        const proyecto = proyectoId === undefined || proyectoId === null || proyectoId === "" || Number(proyectoId) === 0 ? undefined : idSeguro(proyectoId, "proyectoId");
        if (proyecto !== undefined) consulta.andWhere("proyecto.id = :proyectoProveedor", { proyectoProveedor: proyecto });
        return consulta;
      },
      condicionesWhereAnd
    )
      .then((respuesta) => res.json(respuesta))
      .catch((error) => next(error));
  };

  // ** quitarMovimiento
  static quitarMovimiento = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { movimientoId } = req.body;
    const { jwtPayload } = res.locals;
    try {
      await exigirMovimientoVisible(alcanceDe(res.locals), movimientoId);
      // Transaccional; 409 si el movimiento es origen de otros (plan 02 fase 3).
      await MovimientoService.deshacer(movimientoId, jwtPayload.si);
      res.json();
    } catch (error) {
      next(error);
    }
  };

  // Obtener la cantidad de nombres de grupos similares
  static obtenerCanteoNombresSimilares = async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const { nombre } = req.body;
    try {
      const qry = AppDataSource.getRepository(Grupo)
        .createQueryBuilder("grupo")
        .where("grupo.nombre like :nombre", { nombre: `${nombre}%` })
        .getCount();
      const conteo = await qry;
      res.json({conteo});
    } catch (error) {
      next(error);
    }
  }
}

export default GrupoController;
export {
  funcionQueryListadoMovimientos,
  condicionesWhereAnd,
  funcionQueryListadoPrestamosPendientes,
  condicionesWhereAndPrestamosActivos,
};
