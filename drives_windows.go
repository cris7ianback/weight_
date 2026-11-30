//go:build windows

package main

import (
	"fmt"
	"os"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// DriveInfo represents a mounted logical drive on Windows.
type DriveInfo struct {
	Path        string  `json:"path"`
	Label       string  `json:"label"`
	DriveType   string  `json:"driveType"`
	TotalBytes  uint64  `json:"totalBytes"`
	FreeBytes   uint64  `json:"freeBytes"`
	UsedBytes   uint64  `json:"usedBytes"`
	UsedPercent float64 `json:"usedPercent"`
}

func listWindowsDrives() ([]DriveInfo, error) {
	mask, err := windows.GetLogicalDrives()
	if err != nil {
		return nil, err
	}

	var drives []DriveInfo
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) == 0 {
			continue
		}
		letter := fmt.Sprintf("%c:\\", 'A'+i)
		rootPtr, err := windows.UTF16PtrFromString(letter)
		if err != nil {
			continue
		}

		dt := windows.GetDriveType(rootPtr)
		var typeName string
		switch dt {
		case windows.DRIVE_FIXED:
			typeName = "Disco local"
		case windows.DRIVE_REMOVABLE:
			typeName = "Extraíble"
		case windows.DRIVE_REMOTE:
			typeName = "Unidad de red"
		case windows.DRIVE_RAMDISK:
			typeName = "Disco RAM"
		default:
			// Skip CD-ROM / unknown / unmounted drives
			continue
		}

		var freeBytesAvailable, totalBytes, totalFreeBytes uint64
		if err := windows.GetDiskFreeSpaceEx(rootPtr, &freeBytesAvailable, &totalBytes, &totalFreeBytes); err != nil {
			continue
		}
		if totalBytes == 0 {
			continue
		}

		volNameBuf := make([]uint16, windows.MAX_PATH+1)
		_ = windows.GetVolumeInformation(
			rootPtr,
			&volNameBuf[0],
			uint32(len(volNameBuf)),
			nil,
			nil,
			nil,
			nil,
			0,
		)
		label := windows.UTF16ToString(volNameBuf)
		if label == "" {
			label = typeName
		}

		usedBytes := uint64(0)
		if totalBytes >= totalFreeBytes {
			usedBytes = totalBytes - totalFreeBytes
		}
		usedPct := (float64(usedBytes) / float64(totalBytes)) * 100

		drives = append(drives, DriveInfo{
			Path:        letter,
			Label:       label,
			DriveType:   typeName,
			TotalBytes:  totalBytes,
			FreeBytes:   totalFreeBytes,
			UsedBytes:   usedBytes,
			UsedPercent: usedPct,
		})
	}

	return drives, nil
}

// isReparsePoint detects NTFS junctions, symlinks, and mount points so we never
// follow cycles or double-count Windows compatibility junctions (e.g. Documents and Settings).
func isReparsePoint(info os.FileInfo) bool {
	if info == nil {
		return false
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return true
	}
	if sys, ok := info.Sys().(*syscall.Win32FileAttributeData); ok && sys != nil {
		return (sys.FileAttributes & windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0
	}
	return false
}

// isReparsePointByPath is a fallback check when FileInfo is unavailable.
func isReparsePointByPath(path string) bool {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return false
	}
	attrs, err := windows.GetFileAttributes(p)
	if err != nil {
		return false
	}
	_ = unsafe.Sizeof(attrs)
	return (attrs & windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0
}
