package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.Diagnostic;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DiagnosticRepository extends JpaRepository<Diagnostic, String> {
}
