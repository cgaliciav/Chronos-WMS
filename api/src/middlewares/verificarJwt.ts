import { Request, Response, NextFunction } from "express";
import * as jwt from "jsonwebtoken";
import { AppDataSource } from "../data-source";
import { AppError } from "../helpers/errorClases";
import { rutaPermitidaConCambioPendiente } from "../services/PasswordService";

interface jwtPaylodType{
  ui:number,
  u:string,
  si:number,
  /** Cambio de contraseña pendiente (contraseña temporal, hallazgo L2): solo se permiten las rutas para cambiarla. */
  cp?:boolean
}

/** Duración de los tokens (login y renovación). Antes: 12 h en login y 90 d en la renovación que nunca se enviaba. */
export const DURACION_TOKEN = "12h";

/** Validado al arrancar (index.ts exige ≥ 32 caracteres). */
const secreto = () => process.env.JWTSECRET as string;

export const firmarToken = (payload: jwtPaylodType) => jwt.sign(payload, secreto(), { expiresIn: DURACION_TOKEN });

/**
 * Revocación de sesiones (pendiente de la fase 2, hallazgo H16): un token cuya sesión terminó (logout,
 * `sesion.fechaFin`) deja de valer aunque no haya expirado. Para no consultar la BD en cada petición se recuerda
 * durante unos segundos qué sesiones están vigentes; el logout de este proceso la olvida al momento.
 */
const VIGENCIA_CACHE_MS = 15_000;
const sesionesVigentes = new Map<number, number>();

export const olvidarSesion = (sesionId: number) => {
  sesionesVigentes.delete(Number(sesionId));
};

/**
 * 401 de sesión (token ausente, inválido, expirado o de una sesión cerrada). El front los reconoce por
 * `sesionInvalida: true` y cierra la sesión; los demás 401 (falta de rol, login) no llevan la bandera.
 */
const errorDeSesion = (mensaje: string) => new AppError(mensaje, 401, { sesionInvalida: true });

const exigirSesionVigente = async (sesionId: number) => {
  const vista = sesionesVigentes.get(sesionId);
  if (vista !== undefined && Date.now() - vista < VIGENCIA_CACHE_MS) return;
  const [sesion] = await AppDataSource.query("SELECT fechaFin FROM sesion WHERE id = ?", [sesionId]);
  if (!sesion || sesion.fechaFin !== null) {
    sesionesVigentes.delete(sesionId);
    throw errorDeSesion("Sesión terminada. Inicia sesión de nuevo");
  }
  if (sesionesVigentes.size > 10_000) sesionesVigentes.clear();
  sesionesVigentes.set(sesionId, Date.now());
};

const esErrorDeToken = (error: unknown) =>
  error instanceof Error && (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError");

/** Respuesta 403 de un token con contraseña temporal: el front la reconoce por `cambiarPassword: true`. */
export const ERROR_CAMBIO_PENDIENTE = "Debes cambiar tu contraseña temporal antes de continuar";

const verificarYRenovar = async (token: string | undefined, req: Request, res: Response) => {
  if (!token) {
    throw errorDeSesion("Token requerido");
  }
  const jwtPayload = jwt.verify(token, secreto(), { algorithms: ["HS256"] }) as unknown as jwtPaylodType;
  if (!Number.isInteger(jwtPayload.si)) {
    throw errorDeSesion("Token inválido");
  }
  await exigirSesionVigente(jwtPayload.si);
  if (jwtPayload.cp && !rutaPermitidaConCambioPendiente(req.method, req.baseUrl + req.path)) {
    throw new AppError(ERROR_CAMBIO_PENDIENTE, 403, { cambiarPassword: true });
  }
  res.locals.jwtPayload = jwtPayload;
  const { ui, u, si, cp } = jwtPayload;
  // Se renueva el token en cada petición y se envía el NUEVO en la cabecera `t` (antes se enviaba el viejo).
  res.setHeader("Access-Control-Expose-Headers", "t");
  res.setHeader("t", firmarToken(cp ? { ui, u, si, cp } : { ui, u, si }));
};

/** Cabecera `auth`. Un JWT inválido o ausente responde 401. */
export const checkJwt = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verificarYRenovar(req.headers["auth"] as string | undefined, req, res);
    next();
  } catch (error) {
    next(esErrorDeToken(error) ? errorDeSesion("Token inválido") : error);
  }
};

/**
 * Para recursos que el navegador pide sin cabeceras (`<img src>`, descargas): acepta el token en la
 * cabecera `auth` o en el parámetro de consulta `?auth=`. Si `ARCHIVOS_PUBLICOS=true` (transición
 * hasta que el front envíe el token en las URLs de imagen) deja pasar sin token.
 */
const tokenDeCabeceraOConsulta = (req: Request) =>
  (req.headers["auth"] as string | undefined) ?? (typeof req.query.auth === "string" ? req.query.auth : undefined);

export const checkJwtArchivos = async (req: Request, res: Response, next: NextFunction) => {
  const token = tokenDeCabeceraOConsulta(req);
  if (!token && process.env.ARCHIVOS_PUBLICOS === "true") {
    return next();
  }
  try {
    await verificarYRenovar(token, req, res);
    next();
  } catch (error) {
    next(esErrorDeToken(error) ? errorDeSesion("Token inválido") : error);
  }
};

/**
 * Como `checkJwt`, pero acepta también `?auth=`: para `GET /notifications/stream`, porque `EventSource` del navegador
 * no puede enviar cabeceras. Sin la excepción de `ARCHIVOS_PUBLICOS`: siempre exige token (plan 02 · fase 7).
 */
export const checkJwtConsulta = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verificarYRenovar(tokenDeCabeceraOConsulta(req), req, res);
    next();
  } catch (error) {
    next(esErrorDeToken(error) ? errorDeSesion("Token inválido") : error);
  }
};
