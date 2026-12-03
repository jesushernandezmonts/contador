import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { MockConciliacionService } from '../services/mockConciliacionService';

function setup() {
  const service = new MockConciliacionService();
  render(<App service={service} />);
  return { service, user: userEvent.setup() };
}

describe('UI Aislada de Conciliación, Clientes, Admin y Popup de Retorno', () => {
  it('bloquea la confirmación de bloques "Sin clasificar" y permite confirmar los clasificados', async () => {
    const { user } = setup();

    // Esperar carga inicial
    const sinClasificarCard = (await screen.findByText(/10:15 – 10:50/)).closest('article')!;
    const btnConfirmarSinClasificar = within(sinClasificarCard).getByRole('button', {
      name: /Confirmar/i,
    });
    await user.click(btnConfirmarSinClasificar);

    expect(
      await screen.findByText(/No se puede confirmar un bloque "Sin clasificar"/i),
    ).toBeInTheDocument();

    // Confirmar bloque clasificado pendiente (09:00 - 10:15)
    const pendienteCard = screen.getByText(/09:00 – 10:15/).closest('article')!;
    await user.click(within(pendienteCard).getByRole('button', { name: /Confirmar/i }));
    expect(await screen.findByText(/Bloque 09:00–10:15 confirmado/i)).toBeInTheDocument();
  });

  it('permite Reasignar un bloque Sin clasificar y luego confirmarlo', async () => {
    const { user } = setup();
    const card = (await screen.findByText(/10:15 – 10:50/)).closest('article')!;

    await user.click(within(card).getByRole('button', { name: /Reasignar/i }));
    const dialog = screen.getByRole('dialog', { name: /Reasignar bloque/i });
    await user.selectOptions(within(dialog).getByLabelText(/Cliente/i), 'cli-1');
    await user.selectOptions(within(dialog).getByLabelText(/Proceso/i), 'proc-1');
    await user.click(within(dialog).getByRole('button', { name: /Guardar reasignación/i }));

    expect(await screen.findByText(/Bloque reasignado correctamente/i)).toBeInTheDocument();

    const updatedCard = screen.getByText(/10:15 – 10:50/).closest('article')!;
    await user.click(within(updatedCard).getByRole('button', { name: /Confirmar/i }));
    expect(await screen.findByText(/Bloque 10:15–10:50 confirmado/i)).toBeInTheDocument();
  });

  it('permite Fusionar 2 bloques seleccionados', async () => {
    const { user } = setup();
    const cb1 = await screen.findByLabelText(/Seleccionar bloque 09:00/i);
    const cb2 = screen.getByLabelText(/Seleccionar bloque 10:15/i);

    await user.click(cb1);
    await user.click(cb2);
    await user.click(screen.getByRole('button', { name: /Fusionar \(2\)/i }));

    expect(await screen.findByText(/Bloques fusionados/i)).toBeInTheDocument();
    expect(screen.getByText(/09:00 – 10:50/)).toBeInTheDocument();
  });

  it('valida duración al Dividir y divide correctamente con duración válida', async () => {
    const { user } = setup();
    const card = (await screen.findByText(/09:00 – 10:15/)).closest('article')!; // 75 min

    await user.click(within(card).getByRole('button', { name: /Dividir/i }));
    const dialog = screen.getByRole('dialog', { name: /Dividir bloque/i });
    const input = within(dialog).getByLabelText(/Duración primera parte/i);

    await user.clear(input);
    await user.type(input, '80');
    await user.click(within(dialog).getByRole('button', { name: /Dividir bloque/i }));
    expect(
      await within(dialog).findByText(/La duración debe ser menor a 75 min/i),
    ).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, '30');
    await user.click(within(dialog).getByRole('button', { name: /Dividir bloque/i }));
    expect(await screen.findByText(/Bloque dividido en 2 partes/i)).toBeInTheDocument();
    expect(screen.getByText(/09:00 – 09:30/)).toBeInTheDocument();
    expect(screen.getByText(/09:30 – 10:15/)).toBeInTheDocument();
  });

  it('exige motivo obligatorio al Editar tiempo', async () => {
    const { user } = setup();
    const card = (await screen.findByText(/10:50 – 11:30/)).closest('article')!;

    await user.click(within(card).getByRole('button', { name: /Editar/i }));
    const dialog = screen.getByRole('dialog', { name: /Editar bloque con motivo/i });
    const durInput = within(dialog).getByLabelText(/Nueva duración/i);

    await user.clear(durInput);
    await user.type(durInput, '50');
    await user.click(within(dialog).getByRole('button', { name: /Guardar ajuste/i }));

    expect(
      await within(dialog).findByText(/El motivo es obligatorio/i),
    ).toBeInTheDocument();

    await user.type(
      within(dialog).getByLabelText(/Motivo del ajuste/i),
      'Revisión extra de pólizas',
    );
    await user.click(within(dialog).getByRole('button', { name: /Guardar ajuste/i }));

    expect(
      await screen.findByText(/Bloque actualizado con motivo registrado/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Revisión extra de pólizas/i)).toBeInTheDocument();
  });

  it('permite Descartar un bloque y crear un bloque + Manual', async () => {
    const { user } = setup();
    const card = (await screen.findByText(/10:50 – 11:30/)).closest('article')!;
    await user.click(within(card).getByRole('button', { name: /Descartar/i }));
    expect(await screen.findByText(/Bloque 10:50–11:30 descartado/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /\+ Manual/i }));
    const dialog = screen.getByRole('dialog', { name: /Nuevo bloque manual/i });
    await user.click(within(dialog).getByRole('button', { name: /Crear bloque/i }));
    expect(await screen.findByText(/Bloque manual agregado/i)).toBeInTheDocument();
    expect(screen.getByText(/13:00 – 13:30/)).toBeInTheDocument();
  });

  it('gestiona folderPaths y aliases en Clientes', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Clientes/i }));

    const pathInput = await screen.findByLabelText(/folderPaths/i);
    await user.type(pathInput, 'D:\\Respaldo\\Alfa');
    await user.click(screen.getByRole('button', { name: /Agregar ruta/i }));
    expect(await screen.findByText('D:\\Respaldo\\Alfa')).toBeInTheDocument();

    const aliasInput = screen.getByLabelText(/aliases \(palabras clave/i);
    await user.type(aliasInput, 'Alfa_2026');
    await user.click(screen.getByRole('button', { name: /Agregar alias/i }));
    expect(await screen.findByText('Alfa_2026')).toBeInTheDocument();
  });

  it('permite administrar Catálogo de Procesos y Config de Idle en Admin', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Admin/i }));

    await user.type(await screen.findByLabelText(/Código del proceso/i), 'CIERRE');
    await user.type(screen.getByLabelText(/Nombre del proceso/i), 'Cierre Anual');
    await user.click(screen.getByRole('button', { name: /Agregar proceso/i }));
    expect(await screen.findByRole('cell', { name: 'Cierre Anual' })).toBeInTheDocument();

    const umbral = screen.getByLabelText(/Umbral de inactividad/i);
    await user.clear(umbral);
    await user.type(umbral, '15');
    await user.click(screen.getByRole('button', { name: /Guardar config de idle/i }));
    expect(await screen.findByText(/Configuración de idle guardada/i)).toBeInTheDocument();
  });

  it('permite resolver el Popup de Retorno y agrega el bloque recuperado', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /Simular Popup Retorno/i }));

    const dialog = await screen.findByRole('dialog', { name: /Popup de Retorno/i });
    expect(within(dialog).getByText(/18 min/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Aplicar decisión/i }));

    expect(await screen.findByText(/12:30 – 12:48/)).toBeInTheDocument();
  });

  it('muestra la línea de tiempo interactiva, cronómetro en vivo y control de sonido', async () => {
    const { user } = setup();

    // Línea de tiempo interactiva
    const segment = await screen.findByRole('button', {
      name: /Ir al bloque 09:00 a 10:15/i,
    });
    await user.click(segment);
    const card = screen.getByText(/09:00 – 10:15/).closest('article')!;
    expect(card).toHaveClass('is-highlighted');

    // Control de sonido (mutear y reactivar)
    const muteBtn = screen.getByRole('button', {
      name: /Silenciar efectos de sonido/i,
    });
    await user.click(muteBtn);
    expect(
      screen.getByRole('button', { name: /Activar efectos de sonido/i }),
    ).toBeInTheDocument();

    // Cronómetro en vivo (Iniciar -> Pausar -> Reiniciar)
    const startBtn = screen.getByRole('button', { name: /^Iniciar$/i });
    await user.click(startBtn);
    expect(screen.getByRole('button', { name: /Pausar/i })).toBeInTheDocument();
  });

  it('Prueba 2: flujo completo en una sesión (Sin clasificar en ámbar -> Reasignar -> Fusionar -> Dividir -> Editar con motivo -> Descartar -> + Manual -> Confirmar) y navegación con teclado', async () => {
    const { user } = setup();

    // 1. Ver bloque "Sin clasificar" en ámbar (clase sin-clasificar)
    const sinClasificarCard = (await screen.findByText(/10:15 – 10:50/)).closest('article')!;
    expect(sinClasificarCard).toHaveClass('sin-clasificar');

    // Navegación con teclado: abrir modal + Manual y cerrarlo con Escape
    const manualBtn = screen.getByRole('button', { name: /\+ Manual/i });
    manualBtn.focus();
    expect(manualBtn).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: /Nuevo bloque manual/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /Nuevo bloque manual/i })).not.toBeInTheDocument();

    // 2. Reasignar el bloque sin clasificar
    await user.click(within(sinClasificarCard).getByRole('button', { name: /Reasignar/i }));
    const reasignarDialog = screen.getByRole('dialog', { name: /Reasignar bloque/i });
    await user.selectOptions(within(reasignarDialog).getByLabelText(/Cliente/i), 'cli-1');
    await user.selectOptions(within(reasignarDialog).getByLabelText(/Proceso/i), 'proc-1');
    await user.click(within(reasignarDialog).getByRole('button', { name: /Guardar reasignación/i }));
    expect(await screen.findByText(/Bloque reasignado correctamente/i)).toBeInTheDocument();

    // 3. Fusionar 2 bloques (09:00 - 10:15 y 10:15 - 10:50)
    await user.click(screen.getByLabelText(/Seleccionar bloque 09:00/i));
    await user.click(screen.getByLabelText(/Seleccionar bloque 10:15/i));
    await user.click(screen.getByRole('button', { name: /Fusionar \(2\)/i }));
    expect(await screen.findByText(/Bloques fusionados/i)).toBeInTheDocument();

    // 4. Dividir 1 bloque (el fusionado 09:00 - 10:50 de 110 min -> 50 + 60)
    const mergedCard = screen.getByText(/09:00 – 10:50/).closest('article')!;
    await user.click(within(mergedCard).getByRole('button', { name: /Dividir/i }));
    const dividirDialog = screen.getByRole('dialog', { name: /Dividir bloque/i });
    const splitInput = within(dividirDialog).getByLabelText(/Duración primera parte/i);
    await user.clear(splitInput);
    await user.type(splitInput, '50');
    await user.click(within(dividirDialog).getByRole('button', { name: /Dividir bloque/i }));
    expect(await screen.findByText(/Bloque dividido en 2 partes/i)).toBeInTheDocument();

    // 5. Editar tiempo exigiendo motivo obligatorio
    const part1Card = screen.getByText(/09:00 – 09:50/).closest('article')!;
    await user.click(within(part1Card).getByRole('button', { name: /Editar/i }));
    const editarDialog = screen.getByRole('dialog', { name: /Editar bloque con motivo/i });
    const durInput = within(editarDialog).getByLabelText(/Nueva duración/i);
    await user.clear(durInput);
    await user.type(durInput, '55');
    await user.click(within(editarDialog).getByRole('button', { name: /Guardar ajuste/i }));
    expect(await within(editarDialog).findByText(/El motivo es obligatorio/i)).toBeInTheDocument();

    await user.type(within(editarDialog).getByLabelText(/Motivo del ajuste/i), 'Ajuste por llamada');
    await user.click(within(editarDialog).getByRole('button', { name: /Guardar ajuste/i }));
    expect(await screen.findByText(/Bloque actualizado con motivo registrado/i)).toBeInTheDocument();

    // 6. Descartar 1 bloque (10:50 - 11:30)
    const discardCard = screen.getByText(/10:50 – 11:30/).closest('article')!;
    await user.click(within(discardCard).getByRole('button', { name: /Descartar/i }));
    expect(await screen.findByText(/Bloque 10:50–11:30 descartado/i)).toBeInTheDocument();

    // 7. Agregar + Manual
    await user.click(screen.getByRole('button', { name: /\+ Manual/i }));
    const crearDialog = screen.getByRole('dialog', { name: /Nuevo bloque manual/i });
    await user.click(within(crearDialog).getByRole('button', { name: /Crear bloque/i }));
    expect(await screen.findByText(/Bloque manual agregado/i)).toBeInTheDocument();

    // 8. Confirmar el bloque manual recién creado (13:00 - 13:30)
    const manualCard = screen.getByText(/13:00 – 13:30/).closest('article')!;
    await user.click(within(manualCard).getByRole('button', { name: /Confirmar/i }));
    expect(await screen.findByText(/Bloque 13:00–13:30 confirmado/i)).toBeInTheDocument();
  });
});
