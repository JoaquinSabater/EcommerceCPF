"use client";

import { useState, useEffect } from "react";
import { Articulo } from "@/types/types";
import { useCart } from "@/components/CartContext";
import { useAuth } from "@/hooks/useAuth";
import ProductoUnico from "./ProductoUnico";
import ModelosSelectorHeader from "./ModelosSelectorComponents/ModelosSelectorHeader";
import ModelosRecomendados from "./ModelosSelectorComponents/ModelosRecomendados";
import ModelosBuscador from "./ModelosSelectorComponents/ModelosBuscador";
import ModelosListbox from "./ModelosSelectorComponents/ModelosListbox";
import ModelosSeleccionados from "./ModelosSelectorComponents/ModelosSeleccionados";
import { formatModeloDisplay, getStockDisponible } from "./ModelosSelectorComponents/ModelosUtils";
import { showError, showInfo, showSuccess, showWarning } from "@/lib/swal";
import { getInitialQuantity, getMaxAllowedQuantity, getQuantityStep, normalizeQuantity } from "@/lib/quantityRules";

type ModeloSeleccionado = {
  articulo: Articulo;
  cantidad: number;
};

interface ModelosSelectorProps {
  subcategoriaId: number;
  itemId: number; // Para APIs
  sugerenciaActual?: string;
  clubSubDolarMode?: boolean;
}

export default function ModelosSelector({ subcategoriaId, itemId, sugerenciaActual = '', clubSubDolarMode = false }: ModelosSelectorProps) {
  const [modelos, setModelos] = useState<Articulo[]>([]);
  const [articuloUnico, setArticuloUnico] = useState<Articulo | null>(null);
  const [seleccionados, setSeleccionados] = useState<ModeloSeleccionado[]>([]);
  const [modeloActual, setModeloActual] = useState<Articulo | null>(null);
  const [cantidadActual, setCantidadActual] = useState<number>(1);
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);
  const [dolar, setDolar] = useState<number>(1);
  const [loadingModelos, setLoadingModelos] = useState<boolean>(true);
  const [modelosRecomendados, setModelosRecomendados] = useState<string[]>([]);
  const [esModoSimple, setEsModoSimple] = useState<boolean>(false);

  const { addToCart } = useCart();
  const { isAdmin, getPrecioConDescuento, isDistribuidor, esCategoriaExcluida } = useAuth();

  const esSinDescuento = esCategoriaExcluida(subcategoriaId);

  useEffect(() => {
    async function fetchDolar() {
      try {
        const endpoint = esSinDescuento ? '/api/dolar-electronica' : '/api/dolar';
        const res = await fetch(endpoint);
        const data = await res.json();
        setDolar(data.dolar || 1);
        
        console.log(`🟡 Cotización cargada para ${esSinDescuento ? 'categoría excluida' : 'general'}:`, data.dolar);
      } catch (e) {
        console.error('Error cargando cotización:', e);
        setDolar(1);
      }
    }
    fetchDolar();
  }, [esSinDescuento]);

  useEffect(() => {
    let isActive = true;
    setLoadingModelos(true);
    setArticuloUnico(null);
    setModeloActual(null);
    setSeleccionados([]);
    setSearchTerm('');
    const controller = new AbortController();

    const fetchData = async () => {
      try {
        const articulosResponse = await fetch(
          `/api/articulosPorSubcategoria?subcategoriaId=${itemId}${clubSubDolarMode ? '&clubSubDolar=1' : ''}`,
          { signal: controller.signal, cache: 'no-store' }
        );

        if (!articulosResponse.ok) {
          throw new Error('No se pudieron obtener los articulos del item');
        }

        const articulosData = await articulosResponse.json();

        const articulos = articulosData.articulos || [];
        const articulosConStock = articulos.filter((a: Articulo) => Number(a.stock_real || 0) > 0);

        if (!isActive) {
          return;
        }

        setModelos(articulos);

        const modoSimple = articulosConStock.length === 1;
        setEsModoSimple(modoSimple);

        if (modoSimple) {
          setArticuloUnico(articulosConStock[0]);
          setModelosRecomendados([]);
          return;
        }

        try {
          const recomendacionesResponse = await fetch(`/api/recomendaciones?itemId=${itemId}`, {
            signal: controller.signal,
            cache: 'no-store',
          });

          if (!recomendacionesResponse.ok) {
            throw new Error('No se pudieron obtener recomendaciones');
          }

          const recomendacionesData = await recomendacionesResponse.json();
          if (!isActive) {
            return;
          }
          setModelosRecomendados(recomendacionesData.recomendaciones || []);
        } catch {
          if (!isActive) {
            return;
          }
          setModelosRecomendados(["A25", "A15", "G04", "G14", "EDGE 50 ULTRA"]);
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          return;
        }

        console.error('Error cargando modelos:', error);
        setModelos([]);
        setArticuloUnico(null);
        setEsModoSimple(false);
      } finally {
        if (isActive) {
          setLoadingModelos(false);
        }
      }
    };

    void fetchData();
    return () => {
      isActive = false;
      controller.abort();
    };
  }, [itemId, clubSubDolarMode]);

  if (esModoSimple) {
    return (
      <ProductoUnico 
        itemId={itemId}
        subcategoriaId={subcategoriaId}
        initialArticulo={articuloUnico}
        initialDolar={dolar}
        sugerenciaActual={sugerenciaActual}
        clubSubDolarMode={clubSubDolarMode}
      />
    );
  }

  // Una misma etiqueta puede corresponder a dos variantes con precios y stock distintos.
  const codigosElegidos = new Set(seleccionados.map(s => s.articulo.codigo_interno));
  const modelosDisponibles = modelos.filter(
    (m) => !codigosElegidos.has(m.codigo_interno) && Number(m.stock_real || 0) > 0
  );

  const termino = searchTerm.trim().toLowerCase();
  const modelosFiltrados = modelosDisponibles.filter(modelo =>
    modelo.codigo_interno?.toLowerCase().includes(termino) ||
    modelo.modelo.toLowerCase().includes(termino) ||
    modelo.marca_nombre?.toLowerCase().includes(termino)
  );

  const handleAddModelo = () => {
    if (modeloActual && cantidadActual > 0) {
      const stockDisponible = getStockDisponible(modeloActual, seleccionados);
      const cantidadFinal = normalizeQuantity(cantidadActual, modeloActual, stockDisponible);
      
      if (cantidadFinal <= 0) {
        showWarning('Stock insuficiente', `${modeloActual.modelo} tiene ${stockDisponible} unidades disponibles.`);
        return;
      }
      
      if (cantidadFinal < cantidadActual) {
        showInfo('Cantidad ajustada', `Solo se pueden agregar ${cantidadFinal} unidades de ${modeloActual.modelo}.`);
      }
      
      setSeleccionados(prev => prev.some(s => s.articulo.codigo_interno === modeloActual.codigo_interno)
        ? prev
        : [...prev, { articulo: modeloActual, cantidad: cantidadFinal }]);
      setModeloActual(null);
      setCantidadActual(1);
      setSearchTerm("");
    }
  };

  const handleCantidadChange = (value: number) => {
    if (modeloActual) {
      const stockDisponible = getStockDisponible(modeloActual, seleccionados);
      const cantidadMaxima = normalizeQuantity(value, modeloActual, stockDisponible);
      setCantidadActual(cantidadMaxima);
      
      if (value > stockDisponible) {
        console.warn(`Cantidad limitada por stock disponible: ${stockDisponible}`);
      }
    } else {
      setCantidadActual(value);
    }
  };

  const handleModeloActualChange = (modelo: Articulo | null) => {
    setModeloActual(modelo);

    if (modelo) {
      const stockDisponible = getStockDisponible(modelo, seleccionados);
      setCantidadActual(getInitialQuantity(modelo, stockDisponible));
    }
  };

  const handleRemoveSeleccionado = (codigo: string) => {
    setSeleccionados(prev => prev.filter(s => s.articulo.codigo_interno !== codigo));
  };

  const handleAddToCart = () => {
    for (const { articulo, cantidad } of seleccionados) {
      const stockActual = Number(articulo.stock_real || 0);
      if (cantidad > stockActual) {
        showError('Error de stock', `${articulo.modelo} tiene ${stockActual} unidades, intentas agregar ${cantidad}.`);
        return;
      }
    }

    seleccionados.forEach(({ articulo, cantidad }) => {
      if (!articulo.precio_venta || isNaN(Number(articulo.precio_venta))) {
        console.warn(`Artículo sin precio válido: ${articulo.modelo}`);
        articulo.precio_venta = 0;
      }
      
      const articuloConCantidad = {
        ...articulo,
        cantidad: cantidad,
        precio_venta: Number(articulo.precio_venta)
      };
      
      addToCart(articuloConCantidad, articulo.modelo, cantidad, sugerenciaActual);
    });
    
    const totalPesos = seleccionados.reduce((sum, { articulo, cantidad }) => {
      const displayInfo = formatModeloDisplay(articulo, esSinDescuento, dolar, getPrecioConDescuento);
      return sum + (displayInfo.precioArs * cantidad);
    }, 0);
    
    const tieneDescuento = !esSinDescuento && isDistribuidor();
    const tipoProducto = esSinDescuento ? ' (Sin descuento especial)' : '';
    
    const mensajeConSugerencia = sugerenciaActual 
      ? `Se agregaron ${seleccionados.length} modelo(s) al carrito con sugerencias especiales${tipoProducto}. Total: $${Math.round(totalPesos).toLocaleString()} ARS${tieneDescuento ? ' (con descuento distribuidor)' : ''}`
      : `Se agregaron ${seleccionados.length} modelo(s) al carrito${tipoProducto}. Total: $${Math.round(totalPesos).toLocaleString()} ARS${tieneDescuento ? ' (con descuento distribuidor)' : ''}`;
      
    showSuccess('Modelos agregados', mensajeConSugerencia);
    setSeleccionados([]);
  };

  const handleSearchSelect = (modelo: Articulo) => {
    handleModeloActualChange(modelo);
    setSearchTerm("");
    setIsSearchFocused(false);
  };

  const handleRecomendadoSelect = (modeloNombre: string) => {
    const candidatos = modelosDisponibles.filter(m => m.modelo === modeloNombre);
    if (candidatos.length > 1) {
      setModeloActual(null);
      setSearchTerm(modeloNombre);
      setIsSearchFocused(true);
      return;
    }
    const [modeloEncontrado] = candidatos;
    if (modeloEncontrado) {
      const stockDisponible = getStockDisponible(modeloEncontrado, seleccionados);
      if (stockDisponible > 0) {
        handleModeloActualChange(modeloEncontrado);
      } else {
        showWarning('Sin stock', `${modeloNombre} no tiene stock disponible.`);
      }
    }
  };

  return (
    <div>
      <ModelosSelectorHeader 
        esSinDescuento={esSinDescuento}
        isDistribuidor={isDistribuidor}
        sugerenciaActual={sugerenciaActual}
      />

      <ModelosBuscador
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        isSearchFocused={isSearchFocused}
        setIsSearchFocused={setIsSearchFocused}
        modelosFiltrados={modelosFiltrados}
        seleccionados={seleccionados}
        esSinDescuento={esSinDescuento}
        dolar={dolar}
        getPrecioConDescuento={getPrecioConDescuento}
        isDistribuidor={isDistribuidor}
        onSearchSelect={handleSearchSelect}
        loadingModelos={loadingModelos}
      />

      <ModelosListbox
        modeloActual={modeloActual}
        setModeloActual={handleModeloActualChange}
        cantidadActual={cantidadActual}
        setCantidadActual={setCantidadActual}
        quantityStep={getQuantityStep(modeloActual)}
        maxCantidadActual={modeloActual ? getMaxAllowedQuantity(getStockDisponible(modeloActual, seleccionados), modeloActual) : 0}
        modelosFiltrados={modelosFiltrados}
        seleccionados={seleccionados}
        searchTerm={searchTerm}
        esSinDescuento={esSinDescuento}
        dolar={dolar}
        getPrecioConDescuento={getPrecioConDescuento}
        isDistribuidor={isDistribuidor}
        onAddModelo={handleAddModelo}
        onCantidadChange={handleCantidadChange}
        loadingModelos={loadingModelos}
      />

      <ModelosSeleccionados
        seleccionados={seleccionados}
        esSinDescuento={esSinDescuento}
        dolar={dolar}
        getPrecioConDescuento={getPrecioConDescuento}
        isDistribuidor={isDistribuidor}
        onRemoveSeleccionado={handleRemoveSeleccionado}
        onAddToCart={handleAddToCart}
        sugerenciaActual={sugerenciaActual}
      />

      {isSearchFocused && searchTerm && (
        <div 
          className="fixed inset-0 z-10" 
          onClick={() => setIsSearchFocused(false)}
        />
      )}
    </div>
  );
}
