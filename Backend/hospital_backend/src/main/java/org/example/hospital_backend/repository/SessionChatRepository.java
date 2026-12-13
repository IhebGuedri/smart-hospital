package org.example.hospital_backend.repository;

import org.example.hospital_backend.entity.SessionChat;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface SessionChatRepository extends JpaRepository<SessionChat, UUID> {
}
