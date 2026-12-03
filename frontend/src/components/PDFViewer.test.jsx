// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { pdfjs } from 'react-pdf';
import Mammoth from 'mammoth';
import fileService from '../services/fileService';
import PDFViewer from './PDFViewer';

vi.mock('react-pdf', async () => {
  const ReactModule = await import('react');
  return {
    pdfjs: { GlobalWorkerOptions: {} },
    Document: ({ file, children }) => ReactModule.createElement(
      'div',
      { 'data-testid': 'pdf-document', 'data-file-url': file.url },
      children
    ),
    Page: () => ReactModule.createElement('div', { 'data-testid': 'pdf-page' })
  };
});

vi.mock('../services/fileService', () => ({
  default: {
    viewFile: vi.fn(),
    viewPastQuestionPaper: vi.fn(),
    downloadFile: vi.fn()
  }
}));

vi.mock('mammoth', () => ({
  default: {
    convertToHtml: vi.fn()
  }
}));

const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

const renderDocxPreview = (html) => {
  fileService.viewFile.mockResolvedValue({
    data: new Blob(['docx-data']),
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'content-disposition': 'attachment; filename="material.docx"'
    }
  });
  Mammoth.convertToHtml.mockResolvedValue({ value: html });
  return render(<PDFViewer materialId="material-1" canDownload={false} />);
};

describe('PDFViewer', () => {
  afterEach(() => {
    cleanup();
    if (originalCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
    else delete URL.createObjectURL;
    if (originalRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
    else delete URL.revokeObjectURL;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:authenticated-pdf')
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn()
    });
    fileService.viewPastQuestionPaper.mockResolvedValue({
      data: new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      headers: { 'content-type': 'application/pdf' }
    });
  });

  it('configures PDF.js with the locally imported worker URL', () => {
    expect(pdfjs.GlobalWorkerOptions.workerSrc).toBe(pdfjsWorker);
    expect(pdfjsWorker).not.toMatch(/^https?:\/\//);
  });

  it('passes the authenticated PDF response to the renderer without enabling downloads', async () => {
    render(
      <PDFViewer
        pastQuestionPaperId="paper-1"
        fileName="paper.pdf"
        canDownload={false}
      />
    );

    const pdfDocument = await screen.findByTestId('pdf-document');
    expect(fileService.viewPastQuestionPaper).toHaveBeenCalledWith('paper-1');
    expect(pdfDocument.getAttribute('data-file-url')).toBe('blob:authenticated-pdf');
    expect(screen.queryByRole('button', { name: 'Download' })).toBeNull();
  });

  it('previews an authenticated uploaded image', async () => {
    fileService.viewPastQuestionPaper.mockResolvedValue({
      data: new Blob(['image-data'], { type: 'image/png' }),
      headers: { 'content-type': 'image/png' }
    });

    render(
      <PDFViewer
        pastQuestionPaperId="paper-image"
        fileName="paper.png"
        canDownload={false}
      />
    );

    const image = await screen.findByRole('img', { name: 'paper.png' });
    expect(fileService.viewPastQuestionPaper).toHaveBeenCalledWith('paper-image');
    expect(image.getAttribute('src')).toBe('blob:authenticated-pdf');
  });

  it('shows an error when the authenticated PDF request fails', async () => {
    fileService.viewPastQuestionPaper.mockRejectedValue(new Error('Past question file is unavailable.'));
    render(
      <PDFViewer
        pastQuestionPaperId="paper-1"
        fileName="paper.pdf"
        canDownload={false}
      />
    );

    expect(await screen.findByText('Past question file is unavailable.')).toBeTruthy();
    expect(screen.queryByTestId('pdf-document')).toBeNull();
  });

  it('renders DOCX previews without unsafe markup or URL schemes', async () => {
    renderDocxPreview('<p>Safe text</p><script>unsafe()</script><a href="javascript:unsafe()" onclick="unsafe()">Unsafe link</a><a href="https://example.com/path">Safe link</a><img src="javascript:unsafe()" onerror="unsafe()"><img src="data:image/png;base64,aGVsbG8=" alt="Embedded image">');

    expect(await screen.findByText('Safe text')).toBeTruthy();
    expect(screen.queryByText('unsafe()')).toBeNull();
    expect(screen.getByText('Unsafe link').closest('a').hasAttribute('href')).toBe(false);
    expect(screen.getByText('Unsafe link').closest('a').hasAttribute('onclick')).toBe(false);
    expect(screen.getByRole('link', { name: 'Safe link' }).getAttribute('href')).toBe('https://example.com/path');
    expect(screen.getByRole('img', { name: 'Embedded image' }).getAttribute('src')).toBe('data:image/png;base64,aGVsbG8=');
    expect(document.querySelector('img[src^="javascript:"]')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
  });

  it('sanitizes malformed HTML after the browser parser normalizes it', async () => {
    renderDocxPreview('<p>Before<a href="java&#x73;cript:unsafe()" onclick="unsafe()">Unsafe link<p>After');

    expect(await screen.findByText('Before')).toBeTruthy();
    expect(screen.getByText('After')).toBeTruthy();
    const unsafeLink = screen.getByText('Unsafe link').closest('a');
    expect(unsafeLink.hasAttribute('href')).toBe(false);
    expect(unsafeLink.hasAttribute('onclick')).toBe(false);
    expect(screen.queryByText('unsafe()')).toBeNull();
  });

  it('normalizes protocol-relative links to validated HTTP URLs', async () => {
    renderDocxPreview('<a href="//example.com/document">Protocol-relative link</a>');

    const link = await screen.findByRole('link', { name: 'Protocol-relative link' });
    const expectedUrl = new URL('//example.com/document', window.location.origin);
    expect(link.href).toBe(expectedUrl.href);
    expect(['http:', 'https:']).toContain(expectedUrl.protocol);
  });

  it('drops blocked active elements and their contents', async () => {
    renderDocxPreview('<p style="background:url(javascript:unsafe())">Visible</p><script>script payload</script><iframe>iframe payload</iframe><svg><foreignObject>svg payload</foreignObject></svg><object>object payload</object><embed><style>style payload</style>');

    expect(await screen.findByText('Visible')).toBeTruthy();
    expect(screen.getByText('Visible').hasAttribute('style')).toBe(false);
    expect(document.querySelector('script, iframe, svg, object, embed, style')).toBeNull();
    expect(screen.queryByText('script payload')).toBeNull();
    expect(screen.queryByText('iframe payload')).toBeNull();
    expect(screen.queryByText('svg payload')).toBeNull();
    expect(screen.queryByText('object payload')).toBeNull();
    expect(screen.queryByText('style payload')).toBeNull();
  });
});
