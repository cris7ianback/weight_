//go:build windows

package main

import (
	"fmt"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	shell32                = windows.NewLazySystemDLL("shell32.dll")
	procSHQueryRecycleBinW = shell32.NewProc("SHQueryRecycleBinW")
	procSHEmptyRecycleBinW = shell32.NewProc("SHEmptyRecycleBinW")
	procSHFileOperationW   = shell32.NewProc("SHFileOperationW")
)

type shQueryRBInfo struct {
	cbSize      uint32
	_           uint32
	i64Size     int64
	i64NumItems int64
}

type shFileOpStructW struct {
	hwnd                  uintptr
	wFunc                 uint32
	pFrom                 *uint16
	pTo                   *uint16
	fFlags                uint16
	fAnyOperationsAborted int32
	hNameMappings         uintptr
	lpszProgressTitle     *uint16
}

const (
	foDelete          = 0x0003
	fofSilent         = 0x0004
	fofNoConfirmation = 0x0010
	fofAllowUndo      = 0x0040
	fofNoErrorUI      = 0x0400

	sherbNoConfirmation = 0x00000001
	sherbNoProgressUI   = 0x00000002
	sherbNoSound        = 0x00000004
)

// queryRecycleBin returns the total size in bytes and item count across all Recycle Bins.
func queryRecycleBin() (int64, int64, error) {
	info := shQueryRBInfo{
		cbSize: uint32(unsafe.Sizeof(shQueryRBInfo{})),
	}
	r1, _, err := procSHQueryRecycleBinW.Call(
		0,
		uintptr(unsafe.Pointer(&info)),
	)
	if r1 != 0 {
		return 0, 0, fmt.Errorf("SHQueryRecycleBinW failed: 0x%x (%v)", r1, err)
	}
	return info.i64Size, info.i64NumItems, nil
}

// emptyRecycleBin empties the Windows Recycle Bin silently.
func emptyRecycleBin() error {
	r1, _, err := procSHEmptyRecycleBinW.Call(
		0,
		0,
		uintptr(sherbNoConfirmation|sherbNoProgressUI|sherbNoSound),
	)
	// S_OK (0) or E_UNEXPECTED when already empty
	if r1 != 0 && r1 != 0x8000FFFF {
		return fmt.Errorf("SHEmptyRecycleBinW failed: 0x%x (%v)", r1, err)
	}
	return nil
}

// moveToRecycleBin sends a file or folder safely to the Windows Recycle Bin.
func moveToRecycleBin(path string) error {
	utf16Path, err := syscall.UTF16FromString(path)
	if err != nil {
		return err
	}
	// Double-null-terminated string required by SHFileOperationW
	utf16Path = append(utf16Path, 0)

	op := shFileOpStructW{
		wFunc:  foDelete,
		pFrom:  &utf16Path[0],
		fFlags: fofAllowUndo | fofNoConfirmation | fofSilent | fofNoErrorUI,
	}

	r1, _, _ := procSHFileOperationW.Call(uintptr(unsafe.Pointer(&op)))
	if r1 != 0 {
		return fmt.Errorf("no se pudo mover a la papelera (código %d)", r1)
	}
	return nil
}
